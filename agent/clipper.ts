// The clipping agent.
//
// Every booked slot is recorded to its own file. This worker turns each of
// those files into a handful of posts: it reads the segment, decides which
// moments are worth anyone's attention, and cuts them into the three shapes
// the networks actually take — landscape, vertical and square — with the words
// as a sidecar .srt.
//
// Two things make it cheap and fast where the tools podcasters pay for today
// are neither:
//
//   1. The transcript already exists. The captioning agent ran speech-to-text
//      on the segment while it was going out, because the audience wanted
//      captions. Those lines are kept, so clipping costs no second pass of
//      audio and no second bill — and it starts the moment the recorder stops
//      rather than after an upload and a queue.
//   2. Nothing here needs credentials of its own. The API hands out a signed
//      download link and takes the finished files back, so the worker holds
//      one token and no database, no storage keys and no cloud account.
//
// It is a plain Node process — Vercel runs functions, and this needs ffmpeg
// and minutes. Anywhere that runs Node works: LiveKit Cloud Agents, Fly,
// Railway, a small VM.
//
// Put the two secrets in your shell first, so neither ends up in scrollback
// or in a file — read -rs does not echo what you paste:
//
//   read -rs AGENT_TOKEN && export AGENT_TOKEN
//   read -rs ANTHROPIC_API_KEY && export ANTHROPIC_API_KEY
//   read -rs ELEVENLABS_API_KEY && export ELEVENLABS_API_KEY
//   API_BASE=https://www.militaryvoices.ai npx tsx agent/clipper.ts
//
// ELEVENLABS_API_KEY is only needed for a recording that has no live
// transcript — an old episode, or anything staged for a test. Order is live
// transcript, then Scribe, then Deepgram, then local whisper.
//
// With no ANTHROPIC_API_KEY it still runs, falling back to picking the
// densest stretches of speech. That is worse, and it says so.

// A .env if there is one, the platform's own environment if there is not.
// Without this the worker reads only the shell it was launched from, so every
// new terminal starts with no keys and no token — and the token is the one
// thing that cannot be read back out of Vercel once it is marked sensitive.
import "dotenv/config";
import { AsyncLocalStorage } from "node:async_hooks";
import dns from "node:dns/promises";
import { spawn } from "node:child_process";
import { createWriteStream, readFileSync, writeFileSync } from "node:fs";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import Anthropic from "@anthropic-ai/sdk";
import sharp from "sharp";
import { textPath, textWidth } from "../server/textPath.js";
import { titleBand } from "./clipBand.js";
export { titleBand };
import { cutList, snapToAudio, keepRanges, selectGraph, envelope, type Word } from "./refine.js";
import { cleanPicture, intoClean, keptFrames, snapTo, soundGraph, toStore, watchFfmpeg } from "./cleanVideo.js";
import { captionLayout, captionTrack, type CaptionStyle, type TimedWord } from "./wordCaptions.js";
import { glimpseLane } from "./glimpse.js";
import { radioVoiceLane } from "./radioVoice.js";
import { levelLane } from "./levels.js";
import { askForThumb, thumbLane } from "./clipThumbs.js";
import { guestStillLane } from "./guestStill.js";
import { checkClip, checkLane, keptFor, type Geo, type Kit, type Started } from "./clipCheck.js";
import { analyzeFrame, findTiles, type FrameAnalysis } from "./layoutDetect.js";
import { fillFilter, layersFor, maskOf, outside } from "./fillFrame.js";
import { keepNames, swapAcross } from "./keptWords.js";
import { camerasIn, FPS, whenOn, type Cam, type Known } from "./cameraCut.js";
import { joinWords, savedOf, toSave, wordsIn, type Saved } from "./savedWords.js";
import { asFrame, captionSpot, findPair, findThree, sameThree, panelsFor, threeFor, setThree, wideClear, wideSpot, type Three, type FrameSet, setCrop, setHalves, halvesFor, type Half, type Head, headOver, landsAt, lookAgain, lookTimes, pictureIn, samePair, whichOf, wholeIn, movesIn } from "./pairFrame.js";
import { voicedLengthWrong, writeIntroLine, spoken, speak, mixIntro, cardVideo, durationOf, type VoicedBookends } from "./voicedIntro.js";
import { CHECK_MAX_MS, dropDoubles, FILL_GAPS, followOthers, KEEP_GAPS, nudge, padArgs, placePart, safeName, soundOf, stretchChecks, type PartOffset, type TracksJobIn } from "./tracksAlign.js";

const API_BASE = (process.env.API_BASE || "http://localhost:3000").replace(/\/+$/, "");
const AGENT_TOKEN = process.env.AGENT_TOKEN || "";
const POLL_MS = Number(process.env.CLIP_POLL_MS || 5_000);
/** Jobs at once: a long episode no longer holds up a one-minute one behind it. */
const LANES = Math.max(1, Number(process.env.CLIP_WORKERS || 2));
/** How many clips to cut from one segment. Five posts is a week of material. */
const WANTED = Number(process.env.CLIP_COUNT || 4);
const MIN_SEC = 20;
const MAX_SEC = 75;

/**
 * Fail before the first poll, with a sentence that says what to do.
 *
 * "Set" was the only test, and a placeholder is set. Pasting a runbook line
 * with AGENT_TOKEN=… straight into a shell puts a literal ellipsis in the
 * header, and every poll then dies with "Cannot convert argument to a
 * ByteString because the character at index 0 has a value of 8230" — which is
 * a true statement about UTF-8 and tells you nothing about what you did.
 */
function requireToken(): void {
  if (!AGENT_TOKEN) {
    console.error("AGENT_TOKEN is not set. The worker has no way to authenticate.");
    console.error("Find it in Vercel → militaryvoice → Settings → Environment Variables.");
    process.exit(1);
  }
  // HTTP header values are Latin-1. Anything outside it was pasted, not typed.
  const bad = [...AGENT_TOKEN].find((c) => c.charCodeAt(0) > 255);
  if (bad) {
    console.error(
      `AGENT_TOKEN contains "${bad}", which can't go in an HTTP header — ` +
        "it looks like a placeholder was pasted instead of the real token.",
    );
    process.exit(1);
  }
  if (process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY.startsWith("sk-ant-")) {
    console.error("ANTHROPIC_API_KEY doesn't look like a key (it should start with sk-ant-).");
    process.exit(1);
  }
}

interface Line {
  speaker: string;
  text: string;
  startSec: number;
  endSec: number;
}

interface Job {
  /** The podcaster's account-wide default for two people (server/layoutDefault.ts); used only when the person chose nothing and two people are on screen. */
  layoutDefault?: "auto" | "stacked" | "side" | "single";
  /** Look for two people on screen and write a suggestion (never a render): see handleLayoutProbe. */
  layoutProbe?: Record<string, never>;
  recordingId: number;
  title: string;
  durationSec: number;
  downloadUrl: string;
  show: string;
  host: string;
  transcript: Line[];
  /** The show's spelling list (22 Dec): each wrong spelling swapped for the right one in what it hears and burns in. */
  fixes?: { to: string; from: string[] }[];
  /** Only (re)make the clean episode; the clips are already done. */
  cleanOnly?: boolean;
  /** "Edit episode": the source is downloadUrl; cut to trimStart–trimEnd (0 = the end), with an intro and outro. */
  /** A hosted podcast episode: the Library video (downloadUrl) as its MP3. recordingId is the episode's id. */
  episodeAudio?: { episodeId: number; copy?: boolean; mime?: string };
  /** Run of show v2 (29 Nov): check a file before it can go on air (downloadUrl); see handleMediaCheck. recordingId is the check's id. */
  mediaCheck?: { id: number };
  /** A Radio show to cut out of the day's recording (read straight from storage): where it starts and how long it runs, in seconds. */
  radioCut?: { signupId: number; ss: number; dur: number; copies?: number };
  /** Separate tracks (Pro, 22 Dec): a finished studio recording's people to line up on it (agent/tracksAlign.ts). */
  tracks?: TracksJobIn;
  episodeBookends?: { episodeId: number; introUrl: string; outroUrl: string; sig: string };
  /** A published episode getting its show's voiced intro and outro (22 Dec 2026): downloadUrl is the episode; job.transcript may be empty. See handleEpisodeVoiced. */
  episodeVoiced?: { episodeId: number; voiced: VoicedBookends };
  /** The episode with whatever goes before and after it (intro, sponsor spots, outro), in play order; the parts are download addresses. */
  episodeStitch?: { episodeId: number; parts: string[]; sig: string; spots: string; /** When the episode is cut for a mid-roll: the files, and the pieces in order (which file, from and to in seconds). */ sources?: string[]; segments?: { src: number; start?: number; end?: number }[] };
  /** The magazine: one show's segment, cut from the day's recording (downloadUrl) from startSec for durationSec, as an MP3. */
  segmentCut?: { id: number; startSec: number; durationSec: number };
  /** Ask my show: transcribe this episode (downloadUrl) so the AI can answer from it. recordingId is the transcript's id. */
  transcriptJob?: { id: number };
  /** A still from an episode's video, for its picture. */
  episodeStill?: { episodeId: number };
  episodeVideo?: { episodeId: number; artUrl: string };
  /** A SmartLink's living photo (downloadUrl) made small enough for phones. */
  livingSqueeze?: { pageId: number; kind?: "living" | "intro" };
  episodeEdit?: { trimStart: number; trimEnd: number; cuts?: [number, number][]; cardSec?: number; cardMusicUrl?: string; introUrl?: string; outroUrl?: string; introTransition?: "fade" | "black" | "cut"; outroTransition?: "fade" | "black" | "cut"; music?: { url: string; from: number; to: number; level: "under" | "full" }[];
    /** "Focus on whoever's talking" (24 Nov 2026): two tiles → the speaker's tile in long stretches; one person → a gentle reframe. The transcript comes in job.transcript (in this video's own seconds) or is made here. */
    focus?: boolean;
    /** Volume of the whole finished edit, 1 = as is (27 Nov 2026: 0.7 for "30% quieter"). */
    gain?: number;
    /** The show's voiced intro and outro over its guest card (agent/voicedIntro.ts). */
    voiced?: VoicedBookends };
  /** Bring a recording in from elsewhere (Zoom): fetch downloadUrl with these headers, store it, report. */
  importFrom?: { headers: Record<string, string> };
  /** Clips to make from this episode (Pro: 6). Absent = CLIP_COUNT. */
  clipCount?: number;
  /** What the podcaster picked: which shapes, and the caption style. Absent = all three, animated. */
  options?: { formats: Shape[]; captions: "animated" | "classic"; layout?: "stacked" | "single" | "radio" | "side"; more?: { count: number; avoid: [number, number][] }; marks?: number[] };
  /** Picked up again after a stop: the moments that run chose, and the clips already made ("start-end"). */
  resume?: { moments: Moment[]; done: string[] };
  /** A track to play under the clips (a signed link to the MP3). */
  music?: { url: string; name: string };
  /** "Add music" to finished clips: mix the track into each clip's files (from before any music). */
  musicMix?: { url: string; name: string; silent: boolean; clips: { id: number; url: string; verticalUrl: string; squareUrl: string }[] };
  /** "Suggest edits": listen to the episode (this version of it) and recommend the trim and any cuts. */
  suggestEdits?: { source: "clean" | "original" };
  /** "Edit text": remake one clip's three shapes with a new title and subtitle. */
  clipEdit?: { clipId: number; title: string; subtitle: string; startSec: number; endSec: number; shapes?: Shape[]; style?: CaptionStyle | null; fix?: { to: string; from: string[] } | null;
    /** The picture as they placed it themselves, by shape (server/clipFraming.ts): two frames for both people, one for one. people: each one's picture, as fractions. */
    framing?: Framing };
}
/** who: on a clip with three people, which of them show. asked: the podcaster chose that, so without three the clip stays as it is. bothAsked: they just picked "Both people", the same way. */
type Framing = { vertical?: FrameSet; square?: FrameSet; people?: Box[] | null; who?: number[]; asked?: true; bothAsked?: true };

type Shape = "vertical" | "square" | "wide";

interface Moment {
  title: string;
  caption: string;
  reason: string;
  startSec: number;
  endSec: number;
  /** "Mark a clip": the second the host pressed it, when this clip is that marked moment. */
  markSec?: number;
}

// ---------------------------------------------------------------------------
// Talking to the API
// ---------------------------------------------------------------------------

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { "content-type": "application/json", "x-agent-token": AGENT_TOKEN },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

/**
 * Straight to storage, not through the API.
 *
 * Posting the file to the function capped every clip at 4.5MB — Vercel's
 * request body limit — and a vertical with burned-in captions is past that.
 * The job would do all its work and fail on the last step. The worker still
 * holds nothing but its token: it asks for a signed URL and uploads to that.
 */
async function uploadFile(file: string, contentType: string): Promise<string> {
  const name = path.basename(file);
  const signed = await api<{ uploadUrl: string; publicUrl: string }>(
    "POST",
    "/api/agent/clip-files/upload-url",
    { name },
  );
  // Streamed from disk (curl -T), never read into memory: three shapes of two
  // clips at once, held whole, ran the 2GB worker out of memory (27 Sep 2026).
  const size = (await fs.stat(file)).size;
  await run("curl", ["-s", "-f", "--retry", "4", "--retry-all-errors", "--retry-delay", "3", "-X", "PUT", "-T", file, signed.uploadUrl, "-H", `content-type: ${contentType}`]);
  console.log(`   uploaded ${name} (${(size / 1048576).toFixed(1)}MB)`);
  return signed.publicUrl;
}

// ---------------------------------------------------------------------------
// ffmpeg
// ---------------------------------------------------------------------------

// At most this many ffmpeg processes at once, whatever the lanes and clips in
// flight: each decodes video and holds hundreds of MB, and eight together
// (two jobs × two clips × frame grabs) ran the 2GB worker out of memory.
// One on the 2GB worker: two caption renders at once (each holds every
// caption image) still ran it out of memory on 27 Sep. So the default follows
// the machine: one per ~2GB of the container's limit, and never more than its
// CPUs, since encoding is CPU-bound (2 CPU / 8GB: two, not four).
// 8 Oct: one per ~2.6GB, not ~1.9GB. Two ~950MB Marathon segments rendering three shapes each kept
// restarting the 8.6GB worker every five minutes with four at once.
const FFMPEG_SLOTS = Math.max(1, Number(process.env.FFMPEG_SLOTS || Math.min(Math.floor(memoryLimit() / 2.6e9), cpuLimit())));

// Render gives this worker 2GB of temporary disk for everything it writes. Two big sources at once (or one 2.5GB
// full-day recording) filled it, and Render stopped the whole instance ("/tmp exceeded the limit of 2GB", 17 Nov 2026),
// which is the restart every few minutes since the Marathon. Sources now reserve their size against one shared budget:
// a source that can never fit fails with a plain reason, and one that would not fit beside the others waits its turn.
const TMP_BUDGET = Number(process.env.TMP_BUDGET_BYTES || 1.3e9);
let tmpHeld = 0;
async function reserveTmp(bytes: number, tag: string): Promise<() => void> {
  if (bytes > TMP_BUDGET) throw new Error(`the recording is ${(bytes / 1e9).toFixed(1)}GB, more than this worker's ${(TMP_BUDGET / 1e9).toFixed(1)}GB of temporary disk can hold`);
  let told = false;
  while (tmpHeld + bytes > TMP_BUDGET) {
    if (!told) { console.log(`${tag}: waiting for temporary disk (${(tmpHeld / 1e6).toFixed(0)}MB in use)`); told = true; }
    await new Promise((r) => setTimeout(r, 5000));
  }
  tmpHeld += bytes;
  let freed = false;
  return () => { if (!freed) { freed = true; tmpHeld -= bytes; } };
}

/** The container's CPUs (cgroup quota), not the host's. */
function cpuLimit(): number {
  try {
    const [quota, period] = readFileSync("/sys/fs/cgroup/cpu.max", "utf8").trim().split(/\s+/);
    if (quota !== "max" && Number(period) > 0) return Math.max(1, Math.round(Number(quota) / Number(period)));
  } catch { /* cgroup v1 or not Linux */ }
  return os.availableParallelism?.() ?? os.cpus().length;
}

/** The container's memory limit (cgroup), not the host's, which os.totalmem() reports. */
function memoryLimit(): number {
  for (const f of ["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"]) {
    try {
      const n = Number(readFileSync(f, "utf8").trim());
      if (n > 0 && n < os.totalmem()) return n;
    } catch { /* not this cgroup version */ }
  }
  return os.totalmem();
}
let ffmpegBusy = 0;
const ffmpegWaiting: (() => void)[] = [];
// Work from the quick lane (someone watching a text edit) goes to the front of the ffmpeg queue (8 Oct:
// Frank's three title changes spun for over an hour behind full clip runs).
const quickWork = new AsyncLocalStorage<boolean>();
async function slot<T>(work: () => Promise<T>): Promise<T> {
  if (ffmpegBusy >= FFMPEG_SLOTS) await new Promise<void>((r) => (quickWork.getStore() ? ffmpegWaiting.unshift(r) : ffmpegWaiting.push(r)));
  ffmpegBusy++;
  try {
    return await work();
  } finally {
    ffmpegBusy--;
    ffmpegWaiting.shift()?.();
  }
}

function run(bin: string, args: string[]): Promise<string> {
  return bin === "ffmpeg" ? slot(() => runNow(bin, args)) : runNow(bin, args);
}

function runNow(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (code) =>
      code === 0 ? resolve(out || err) : reject(new Error(`${bin} exited ${code}: ${err.slice(-1200)}`)),
    );
  });
}

const ffmpeg = (args: string[]) => run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);



/** h264 will not encode an odd dimension, and stacking halves one twice. */
const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

/**
 * Where the actual picture is inside the frame.
 *
 * Recorders letterbox. This source is a 1920x1080 file whose content is
 * 1920x758 with 270px of black on top — and scaling *that* into a vertical
 * canvas means carefully blurring a black bar and placing a postage stamp in
 * the middle of it. Everything downstream works off the real rectangle.
 *
 * Sampled a few seconds in, because the first frames of a cut are often a
 * transition and can read as smaller than the shot.
 */
export async function contentRect(
  source: string,
  atSec: number,
  within?: { w: number; h: number; x: number; y: number },
): Promise<{ w: number; h: number; x: number; y: number } | null> {
  try {
    const pre = within ? `crop=${within.w}:${within.h}:${within.x}:${within.y},` : "";
    const out = await run("ffmpeg", [
      "-hide_banner", "-ss", String(atSec + 2), "-t", "3", "-i", source,
      "-vf", `${pre}cropdetect=24:2:0`, "-f", "null", "-",
    ]);
    const found = [...out.matchAll(/crop=(\d+):(\d+):(\d+):(\d+)/g)].pop();
    if (!found) return null;
    const [, w, h, x, y] = found.map(Number);
    return w > 0 && h > 0 ? { w, h, x, y } : null;
  } catch {
    return null;
  }
}

/** Wrap honestly — no line wider than the box. */
export function wrapCaption(text: string, size: number, boxW: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${w}` : w;
    if (textWidth(next, size, "bold") <= boxW || !cur) cur = next;
    else {
      out.push(cur);
      cur = w;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * One spoken line becomes as many captions as it needs.
 *
 * Every transcript line used to be exactly one caption, and a line too long
 * for two display lines was shrunk until it fitted — then, if it still did
 * not, truncated with an ellipsis. That silently dropped the end of what
 * somebody said off the bottom of their own clip. Speech is not optional
 * content.
 *
 * So a long line is split into successive captions of two display lines each,
 * and the line's duration is shared out by character count — which tracks how
 * long each part took to say closely enough that the words stay under the
 * voice.
 */
export function splitCaptions(caps: Line[], W: number, H: number): Line[] {
  const size = Math.round(H * 0.042);
  const boxW = Math.round(W * 0.86);
  const out: Line[] = [];
  for (const c of caps) {
    const wrapped = wrapCaption(c.text, size, boxW);
    if (wrapped.length <= 2) {
      out.push(c);
      continue;
    }
    const chunks: string[] = [];
    for (let i = 0; i < wrapped.length; i += 2) chunks.push(wrapped.slice(i, i + 2).join(" "));
    const total = chunks.reduce((n, t) => n + t.length, 0) || 1;
    let at = c.startSec;
    const span = Math.max(0.1, c.endSec - c.startSec);
    chunks.forEach((text, i) => {
      const share = i === chunks.length - 1 ? c.endSec - at : span * (text.length / total);
      out.push({ speaker: c.speaker, text, startSec: at, endSec: at + share });
      at += share;
    });
  }
  return out;
}

/**
 * One caption, drawn as vector outlines on transparency.
 *
 * This ffmpeg has 489 filters and none of them is `subtitles` — the build
 * carries no libass — so burning words in with an .ass file is not available
 * here and would not be guaranteed on whatever host this runs on next either.
 * The title band already solved the same problem the same way: outlines travel
 * with the code, need no font installed, and look identical everywhere.
 *
 * White with a heavy dark stroke rather than a box. A box is easier and reads
 * as a caption; a stroke reads as the video, which is the difference between
 * these and something that looks captioned after the fact.
 */
export async function captionPng(text: string, W: number, H: number): Promise<{ buf: Buffer; h: number }> {
  const boxW = Math.round(W * 0.86);
  const wrapAt = (size: number): string[] => wrapCaption(text, size, boxW);

  // Two lines at most — three covers a face, which is the thing the clip is
  // of. The way that used to be enforced was to glue the overflow lines
  // together: `lines.splice(1, 2, lines[1] + " " + lines[2])`. Nothing
  // re-measured the result, so a caption that wrapped to three lines produced
  // a second line far wider than the box and it ran straight off both edges of
  // the frame. Shrinking until it genuinely fits is the honest version.
  const ideal = Math.round(H * 0.042);
  const floor = Math.round(H * 0.026);
  let size = ideal;
  let lines = wrapAt(size);
  while (lines.length > 2 && size > floor) {
    size = Math.round(size * 0.93);
    lines = wrapAt(size);
  }
  // Still too long at the smallest readable size: a caption line this long is
  // a transcript bug, not a design problem. Keep two lines and say so.
  if (lines.length > 2) lines = [lines[0], `${lines[1]} …`];
  const lead = Math.round(size * 1.22);

  const h = lead * lines.length + Math.round(size * 0.5);
  const stroke = Math.max(3, Math.round(size * 0.16));
  const body = lines
    .map((line, i) => {
      const y = Math.round(size * 0.95) + i * lead;
      const path = textPath(line, { x: W / 2, y, size, weight: "bold", fill: "#ffffff", anchor: "middle" });
      const d = path.match(/d="([^"]*)"/)?.[1] ?? "";
      // Stroke first, fill over it, so the outline sits behind the letterform
      // instead of eating into it.
      return `<path d="${d}" fill="none" stroke="#000000" stroke-width="${stroke}" stroke-linejoin="round" opacity="0.85"/>${path}`;
    })
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}">${body}</svg>`;
  return { buf: await sharp(Buffer.from(svg)).png().toBuffer(), h };
}

/**
 * The geometry of one moment: the picture, and each speaker's panel inside it.
 *
 * Splitting the overall content rect down the middle was the obvious move and
 * it is wrong. On this source the whole rect is 1920x758 but each speaker's
 * tile is only 960x540 — the extra 218px is the show's logo sitting in the
 * corner. Halving the tall rect therefore stacked two panels each carrying a
 * band of black, which is exactly the dead space the stacking was meant to
 * remove.
 *
 * So each half is measured on its own. Slower by two ffmpeg calls per moment
 * and worth it: this is the difference between two faces filling the frame and
 * two faces with a black stripe between them.
 */
export async function frameGeometry(source: string, atSec: number) {
  const whole = await contentRect(source, atSec);
  if (!whole) return { whole: null, left: null, right: null, stack: false };

  // Wider than 2:1 is a side-by-side two-shot. One camera does not produce
  // that; two panels beside each other always do.
  const stack = whole.w / whole.h >= 2;
  if (!stack) return { whole, left: null, right: null, stack };

  const mid = Math.floor(whole.w / 2);
  const [l, r] = await Promise.all([
    contentRect(source, atSec, { w: mid, h: whole.h, x: whole.x, y: whole.y }),
    contentRect(source, atSec, { w: whole.w - mid, h: whole.h, x: whole.x + mid, y: whole.y }),
  ]);
  // A half that reads as empty falls back to its share of the whole, which is
  // the old behaviour and still better than failing the render.
  const left = l ? { ...l, x: l.x + whole.x, y: l.y + whole.y } : { w: mid, h: whole.h, x: whole.x, y: whole.y };
  const right = r
    ? { ...r, x: r.x + whole.x + mid, y: r.y + whole.y }
    : { w: whole.w - mid, h: whole.h, x: whole.x + mid, y: whole.y };
  return { whole, left, right, stack };
}

// ---------------------------------------------------------------------------
// Speaker focus
// ---------------------------------------------------------------------------
// One camera on a room — a round table, a stage — makes a vertical clip a
// strip of tiny people. Two panels side by side are handled by stacking; this
// is for everything else. The model looks at a frame from the middle of the
// moment with what is being said, and points at the person saying it. The
// vertical and square cuts then frame them instead of the room.

type Box = { w: number; h: number; x: number; y: number };

/** head: just the head, hair to chin, of the one person in `whole`. Otherwise the head and shoulders of whoever is speaking. */
export async function speakerFocus(source: string, m: Moment, words: string, whole: Box | null, dir: string, atSec?: number, head = false): Promise<Box | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || !whole) return null;
  try {
    const at = atSec ?? m.startSec + (m.endSec - m.startSec) / 2;
    const frame = path.join(dir, `focus-${Math.round(at * 10)}.jpg`);
    await run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-ss", String(at), "-i", source, "-frames:v", "1",
      // 768 wide: enough to see who's talking, a third of the image tokens of 1280.
      "-vf", `crop=${even(whole.w)}:${even(whole.h)}:${whole.x}:${whole.y},scale=768:-2`, frame]);
    const img = (await fs.readFile(frame)).toString("base64");
    const client = new Anthropic({ apiKey: key, timeout: 45_000, maxRetries: 1 }) // a stalled look must not hold the job for half an hour;
    // Pointing at who's speaking is a small look, asked ~10 times a clip:
    // Sonnet does it well at a fraction of Opus's price. Opus stays on
    // choosing the moments, which is the product.
    const res = await client.messages.create({
      model: process.env.FOCUS_MODEL || "claude-sonnet-5",
      max_tokens: 1000,
      tools: [{
        name: "speaker_box",
        description: head ? "Where the person's head is, as fractions of the image (0 to 1)." : "Where the person speaking in this moment is, as fractions of the image (0 to 1).",
        input_schema: {
          type: "object" as const,
          properties: {
            found: { type: "boolean", description: head ? "False if no head is visible." : "False if you can't tell who is speaking or nobody is visible." },
            x: { type: "number", description: head ? "Left edge of a box around the head only, 0-1." : "Left edge of a box around the speaker's head and shoulders, 0-1." },
            y: { type: "number", description: "Top edge, 0-1." },
            w: { type: "number", description: "Width, 0-1." },
            h: { type: "number", description: "Height, 0-1." },
          },
          required: ["found"],
        },
      }],
      tool_choice: { type: "tool", name: "speaker_box" },
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: img } },
          { type: "text", text: head ? "One person on camera. Draw a tight box around their whole head: from the top of the hair (or hat) to the bottom of the chin (or beard), ear to ear. Not the neck or shoulders. If you can't see a head, say found: false." : `This frame is from the middle of a clip. What is being said in the clip:\n\n"${words.slice(0, 1500)}"\n\nDraw a box around the head and shoulders of the person most likely speaking — look for an open mouth, who others are facing, a microphone. If it's one person on camera, box them. If you genuinely can't tell, say found: false.` },
        ],
      }],
    });
    const use = res.content.find((c) => c.type === "tool_use");
    const b = use && use.type === "tool_use" ? (use.input as { found?: boolean; x?: number; y?: number; w?: number; h?: number }) : null;
    if (!b?.found || ![b.x, b.y, b.w, b.h].every((v) => typeof v === "number" && v >= 0 && v <= 1) || (b.w ?? 0) < 0.02 || (b.h ?? 0) < 0.02) return null;
    // Back to source pixels.
    return { x: Math.round(whole.x + b.x! * whole.w), y: Math.round(whole.y + b.y! * whole.h), w: Math.round(b.w! * whole.w), h: Math.round(b.h! * whole.h) };
  } catch (err) {
    console.warn(`speaker focus skipped: ${(err as Error).message}`);
    return null;
  }
}

/**
 * The camera cuts inside a moment, as offsets from its start. A produced show
 * switches angles every few seconds, and one crop for the whole moment frames
 * an empty chair the moment the camera moves. Shots under a second and a half
 * fold into the one before — a flash cut isn't worth reframing for.
 */
export async function shotsIn(source: string, m: Moment): Promise<{ from: number; to: number }[]> {
  const len = m.endSec - m.startSec;
  let cuts: number[] = [];
  try {
    const out = await run("ffmpeg", ["-hide_banner", "-ss", String(m.startSec), "-t", String(len), "-i", source, "-vf", "scale=320:-2,select='gt(scene,0.32)',showinfo", "-an", "-f", "null", "-"]);
    cuts = [...out.matchAll(/pts_time:([\d.]+)/g)].map((x) => Number(x[1])).filter((t) => t > 0.5 && t < len - 0.5);
  } catch {
    cuts = [];
  }
  const edges = [0, ...cuts, len];
  const shots: { from: number; to: number }[] = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const from = edges[i], to = edges[i + 1];
    if (shots.length && to - from < 1.5) shots[shots.length - 1].to = to;
    else shots.push({ from, to });
  }
  // A first shot under 1.5s merges forward instead.
  if (shots.length > 1 && shots[0].to - shots[0].from < 1.5) { shots[1].from = 0; shots.shift(); }
  return shots.slice(0, 12);
}

const focusOf = (g: unknown): Box | null => ((g as { focus?: Box | null } | undefined)?.focus ?? null);
const shotsOf = (g: unknown) => (g as { focusShots?: { from: number; to: number; focus: Box | null }[] | null } | undefined)?.focusShots ?? null;
/** Two people on screen: each one's own picture, and where their head is in it, hair to chin (null: couldn't tell). */
type Two = { pics: [Box, Box]; heads: [Head | null, Head | null] };
const twoOf = (g: unknown): Two | null => ((g as { two?: Two | null } | undefined)?.two ?? null);
/** Three people on screen (24 Dec 2026): each one's picture, and which of them show in this clip. With two of them, `two` has those. */
type All = { pics: Box[]; heads: (Head | null)[]; who: number[] };
const allOf = (g: unknown): All | null => ((g as { all?: All | null } | undefined)?.all ?? null);
/** A clip that switches between cameras, each framed once (agent/cameraCut.ts). Only with its switch on. */
const camsOf = (g: unknown): Cam[] | null => ((g as { cams?: Cam[] | null } | undefined)?.cams ?? null);
/** The framing the podcaster set, and the size of the picture it's a fraction of. */
const setFor = (g: unknown) => ((g as { set?: { framing: Framing; src: { w: number; h: number } } } | undefined)?.set ?? null);
/** "Just the speaker" with two on screen: the picture of whoever is framed, so the other one never shows in the crop. */
const roomFor = (g: unknown, focus: Box | null, all: Box): Box => {
  const solo = (g as { solo?: Box[] | null } | undefined)?.solo;
  return solo ? solo[focus ? whichOf(solo, focus) : 0] : all;
};

/** Grow a speaker box to a panel's shape, with room around them, kept inside the picture. */
export function frameAround(focus: Box, within: Box, aspect: number): Box {
  let w = Math.max(focus.w * 1.9, focus.h * 1.9 * aspect);
  let h = w / aspect;
  if (w > within.w) { w = within.w; h = w / aspect; }
  if (h > within.h) { h = within.h; w = h * aspect; }
  const cx = focus.x + focus.w / 2;
  const cy = focus.y + focus.h * 0.62; // head a little above centre
  const x = Math.min(Math.max(within.x, cx - w / 2), within.x + within.w - w);
  // Never below the top of the head: in a small picture (a phone in its tile) the frame is hardly taller than the person, and
  // centring it cut into their hair (23 Dec 2026).
  const y = Math.min(Math.max(within.y, Math.min(cy - h / 2, focus.y - h * 0.06)), within.y + within.h - h);
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

/**
 * Headroom (Andrew, 16 Dec 2026: Dennis's head touched the title band on Frank's #62 clips). When the framed box is
 * already at the top of the picture and the head is closer than 10% of the frame to it, cropping can't help: the camera
 * cut them off. Then the crop widens a little (keeping the speaker centred) and the picture sits lower on the stage
 * over a blur of itself, so the head gets air above it. Never more than 18% of the frame; none when it isn't needed.
 */
export function headroomFor(f: Box, focus: Box, within: Box): { crop: Box; fgShare: number } | null {
  const want = 0.1 * f.h;
  const gap = focus.y - f.y;
  if (f.y > within.y + 1 || gap >= want) return null;
  let extra = Math.min(want - gap, 0.18 * f.h);
  let w = f.w * (f.h + extra) / f.h;
  if (w > within.w) { w = within.w; extra = f.h * (w / f.w) - f.h; }
  if (extra < 0.02 * f.h) return null;
  const cx = f.x + f.w / 2;
  const x = Math.min(Math.max(within.x, cx - w / 2), within.x + within.w - w);
  return { crop: { x: Math.round(x), y: f.y, w: Math.round(w), h: f.h }, fgShare: f.h / (f.h + extra) };
}

/** A framed speaker onto the stage, with headroom when the camera left none (headroomFor). */
function framedChain(input: string, f: Box, focus: Box | null, within: Box, W: number, videoH: number, out: string, post = ""): string[] {
  const hr = focus ? headroomFor(f, focus, within) : null;
  if (!hr) return [`[${input}]crop=${even(f.w)}:${even(f.h)}:${f.x}:${f.y},scale=${W}:${videoH},setsar=1${post}[${out}]`];
  const c = hr.crop, fgH = even(videoH * hr.fgShare);
  return [
    `[${input}]crop=${even(c.w)}:${even(c.h)}:${c.x}:${c.y},split=2[${out}hb][${out}hf]`,
    `[${out}hb]scale=${W}:${videoH}:force_original_aspect_ratio=increase,crop=${W}:${videoH},scale=${even(W / 8)}:${even(videoH / 8)},boxblur=4:2,scale=${W}:${videoH},setsar=1[${out}bg]`,
    `[${out}hf]scale=${W}:${fgH},setsar=1[${out}fg]`,
    `[${out}bg][${out}fg]overlay=0:${videoH - fgH}${post}[${out}]`,
  ];
}

/** No speaker found in a shot: the picture's full height, centred (Creatomate's rule). */
function wholeHeight(r: Box, aspect: number): Box {
  const w = Math.min(r.w, r.h * aspect);
  return { x: Math.round(r.x + (r.w - w) / 2), y: r.y, w: Math.round(w), h: r.h };
}

/** One edge of a half's cut for ffmpeg: a number, or its place over time when it follows somebody. */
function over(h: Half, k: "x" | "y"): string {
  const p = h.pan;
  if (!p || p.every((v) => Math.abs(v[k] - h.crop[k]) <= 0.5)) return String(Math.round(h.crop[k]));
  let e = p[p.length - 1][k].toFixed(1);
  for (let i = p.length - 2; i >= 0; i--) {
    const a = p[i], b = p[i + 1], s = `((t-${a.t.toFixed(2)})/${Math.max(0.01, b.t - a.t).toFixed(2)})`;
    // Eased, not a jerk: slow out and slow in.
    e = `if(lt(t,${b.t.toFixed(2)}),${Math.abs(b[k] - a[k]) < 0.05 ? a[k].toFixed(1) : `${a[k].toFixed(1)}+(${(b[k] - a[k]).toFixed(1)})*${s}*${s}*(3-2*${s})`},${e})`;
  }
  return `'if(lt(t,${p[0].t.toFixed(2)}),${p[0][k].toFixed(1)},${e})'`;
}

/** Cut one moment into one shape. */
export async function render(
  source: string,
  out: string,
  m: Moment,
  shape: "wide" | "vertical" | "square",
  band?: { file: string; height: number },
  geo?: Awaited<ReturnType<typeof frameGeometry>>,
  captions?: { text: string; startSec: number; endSec: number }[],
  dir?: string,
  // Animated captions: word timings from the start of the clip. Drawn here
  // the way Creatomate drew them, with its framing (it follows a camera that
  // cuts, and puts a picture it can't frame whole over a blur of itself).
  words?: TimedWord[],
  // The clip's own caption size and place (Pōstify's editor); none = the usual.
  style?: CaptionStyle | null,
): Promise<void> {
  const dur = (m.endSec - m.startSec).toFixed(2);
  const size = shape === "wide" ? [1920, 1080] : shape === "vertical" ? [1080, 1920] : [1080, 1080];
  const [W, H] = size;
  const videoH = even(band ? H - band.height : H);

  // Everything starts from the real picture, not the file's frame. See
  // contentRect: recorders letterbox, and blurring a black bar to fill a
  // vertical canvas is how you get a postage stamp floating in grey.
  const r = geo?.whole ?? null;
  const cut = r ? `crop=${even(r.w)}:${even(r.h)}:${r.x}:${r.y},` : "";

  const chain: string[] = [];
  const shotInputs: string[] = [];
  let movedPast = false;
  /**
   * A picture its podcaster moved past its own edge, with the rest filled (Andrew, 24 Dec 2026; agent/fillFrame.ts). From one stream to
   * another of the part's size, or null when nothing is past the edge: then it's drawn as it always was. The mask is an input of its own.
   */
  const filled = async (i: string, o: string, c: Box, pic: Box, to: { w: number; h: number }, foot: number, fine: string): Promise<string[] | null> => {
    if (!outside(c, pic)) return null;
    movedPast = true;
    const f = layersFor(c, pic, to, true, foot);
    if (f.back) { const file = `${out}-past-${shotInputs.length / 2}.png`; await sharp(maskOf(f), { raw: { width: f.sharp.to.w, height: f.sharp.to.h, channels: 1 } }).png().toFile(file); shotInputs.push("-i", file); }
    return fillFilter(i, f, to, `[${shotInputs.length / 2}:v]`, o, shotInputs.length / 2, fine);
  };
  /** Both faces as they land in the clip: the captions keep off them, unless the person chose the captions' place. */
  let faces: { usual: Box; looks: Box[] }[] = [];
  let few: Box[] = [];
  const spot = (h: number, want: number) => (faces.length && style?.pos == null ? shape === "wide" ? wideSpot(faces, H, h, want) : captionSpot(faces, H, H - videoH, h, seam ?? (faces.length > 1 && shape === "vertical" ? H - videoH / 2 : want), shape === "vertical" || seam !== null, movedPast) : null);
  // Three people: the captions belong where the last one's picture begins, between two heads.
  const three = shape === "wide" ? null : allOf(geo), everyone = three?.who.length === 3 && setFor(geo)?.framing[shape]?.length !== 1 && setFor(geo)?.framing[shape]?.length !== 2;
  const seam = everyone ? panelsFor(3, W, H, H - videoH)[2].y - 2 : null;
  if (shape === "wide") {
    // Three people: the whole picture as it is, and the captions off the third one's mouth (wideHeads).
    const low = (geo as { low?: (Head | null)[] } | undefined)?.low;
    if (r && low) faces = low.flatMap((b) => (b ? [landsAt(b, wholeIn(r, { x: 0, y: 0, w: W, h: videoH }))] : []));
    // One or two people: only if the usual place is on somebody's face (wideClear).
    const near = (geo as { near?: Head[] } | undefined)?.near;
    if (r && near && !low) few = near.map((b) => landsAt(b, wholeIn(r, { x: 0, y: 0, w: W, h: videoH })).usual);
    // A wide shot in a wide frame keeps its letterbox — cropping a two-shot to
    // 16:9 is how one of the two people disappears. The blur is of real
    // picture now rather than of the black bar it used to be given.
    chain.push(
      `[0:v]${cut}scale=${W}:${videoH}:force_original_aspect_ratio=increase,crop=${W}:${videoH},scale=${even(W / 8)}:${even(videoH / 8)},boxblur=4:2,scale=${W}:${videoH},setsar=1[bg]`,
      `[0:v]${cut}scale=${W}:${videoH}:force_original_aspect_ratio=decrease,setsar=1[fg]`,
      `[bg][fg]overlay=(W-w)/2:(H-h)/2[stage]`,
    );
  } else if (everyone && three) {
    // Everyone, each in their own part: one over the other in a vertical, two over one in a square. As the podcaster placed them,
    // or as we do. A head that can't be whole there: each picture whole, over a soft blur of itself.
    const set = setFor(geo), theirs = set?.framing[shape], to = panelsFor(3, W, H, H - videoH);
    const parts = theirs ? setThree(theirs, three.pics, set!.src, W, H, H - videoH) : threeFor(three.pics, W, H, H - videoH, three.heads);
    faces = three.heads.flatMap((b, k) => (b ? [landsAt(b, parts ? parts[k] : wholeIn(three.pics[k], to[k]))] : []));
    chain.push(`[0:v]split=3[i0][i1][i2]`);
    for (const [k, t] of to.entries()) {
      const tw = even(t.w), th = even(t.h);
      if (parts) {
        const c = parts[k].crop, past = theirs && (await filled(`[i${k}]`, `[p${k}]`, c, three.pics[k], { w: tw, h: th }, (theirs[k][0].foot ?? 0) * set!.src.h, th / c.h > 1.5 ? ":flags=lanczos,unsharp=5:5:0.7:3:3:0" : ""));
        if (past) chain.push(...past);
        else chain.push(`[i${k}]crop=${even(c.w)}:${even(c.h)}:${over(parts[k], "x")}:${over(parts[k], "y")},scale=${tw}:${th}${th / c.h > 1.5 ? ":flags=lanczos,unsharp=5:5:0.7:3:3:0" : ""},setsar=1[p${k}]`);
      } else {
        const b = three.pics[k];
        chain.push(`[i${k}]crop=${even(b.w)}:${even(b.h)}:${Math.round(b.x)}:${Math.round(b.y)},split=2[a${k}][b${k}]`,
          `[a${k}]scale=${tw}:${th}:force_original_aspect_ratio=increase,crop=${tw}:${th},scale=${even(tw / 8)}:${even(th / 8)},boxblur=4:2,scale=${tw}:${th},setsar=1[g${k}]`,
          `[b${k}]scale=${tw}:${th}:force_original_aspect_ratio=decrease,setsar=1[f${k}]`, `[g${k}][f${k}]overlay=(W-w)/2:(H-h)/2[p${k}]`);
      }
    }
    // The thin lines between them are the title band's navy.
    const y = (k: number) => Math.round(to[k].y - (H - videoH)), x = (k: number) => Math.round(to[k].x);
    chain.push(`[p0]pad=${W}:${videoH}:0:0:color=#000741[q0]`, `[q0][p1]overlay=${x(1)}:${y(1)}[q1]`, `[q1][p2]overlay=${x(2)}:${y(2)}[stage]`);
  } else if (setFor(geo)?.framing[shape]) {
    // Where the podcaster put it themselves (Andrew, 23 Dec 2026). Kept inside each person's own picture; what's in the frame is theirs to choose.
    const { framing, src } = setFor(geo)!, frames = framing[shape]!, known = framing.people?.map((p) => ({ x: p.x * src.w, y: p.y * src.h, w: p.w * src.w, h: p.h * src.h }));
    const all: Box = { x: 0, y: 0, w: src.w, h: src.h }, two = twoOf(geo), pics = two?.pics ?? (known?.length === 2 ? (known as [Box, Box]) : [all, all]);
    // Three frames and we don't have the three: never two of them drawn as if that was all.
    if (frames.length === 3) throw new Error("couldn't find the three people their framing is for");
    const at = (c: Box) => `crop=${even(c.w)}:${even(c.h)}:${Math.round(c.x)}:${Math.round(c.y)}`, fine = (from: number, to: number) => (to / from > 1.5 ? ":flags=lanczos,unsharp=5:5:0.7:3:3:0" : "");
    if (frames.length === 2) {
      const halves = setHalves(frames, pics, src, W, H, H - videoH), down = shape === "vertical", hw = even(halves[0].to.w), hh = even(halves[0].to.h);
      if (two) faces = two.heads.flatMap((b, k) => (b ? [landsAt(b, halves[k])] : []));
      const past = [0, 1].map(() => false);
      for (const k of [0, 1] as const) {
        const got = await filled(k ? "[rr]" : "[l]", `[past${k}]`, halves[k].crop, pics[k], { w: hw, h: hh }, (frames[k][0].foot ?? 0) * src.h, fine(halves[k].crop.h, hh));
        if (got) { chain.push(...got); past[k] = true; }
      }
      const part = (k: 0 | 1, i: string) => (past[k] ? `[past${k}]null` : `[${i}]${at(halves[k].crop)},scale=${hw}:${hh}${fine(halves[k].crop.h, hh)},setsar=1`);
      chain.push(`[0:v]split=2[l][rr]`, `${part(0, "l")},pad=${down ? W : W - hw}:${down ? videoH - hh : videoH}:0:0:color=#000741[top]`, `${part(1, "rr")}[bot]`, `[top][bot]${down ? "vstack" : "hstack"}=inputs=2[stage]`);
    } else {
      // One person: inside whichever picture the frame is on, so the other one never shows.
      const f = frames[0][0], rooms = (geo as { solo?: Box[] | null }).solo ?? two?.pics ?? (known?.length ? known : null);
      const room = rooms?.find((p) => f.x * src.w >= p.x && f.x * src.w <= p.x + p.w && f.y * src.h >= p.y && f.y * src.h <= p.y + p.h) ?? r ?? all;
      const c = setCrop(f, room, W / videoH, src);
      chain.push(...((await filled("[0:v]", "[stage]", c, room, { w: W, h: videoH }, (f.foot ?? 0) * src.h, fine(c.h, videoH))) ?? [`[0:v]${at(c)},scale=${W}:${videoH}${fine(c.h, videoH)},setsar=1[stage]`]));
    }
  } else if (geo?.stack && geo.left && geo.right) {
    // Two panels stacked, each cropped to the speaker's own tile rather than
    // to half the overall rect — see frameGeometry for why that distinction
    // is the whole ballgame. Each fills 1080 wide and half the remaining
    // height, so two faces end up roughly four times the size letterboxing
    // gave them.
    const panel = even(videoH / 2);
    // Each person fills their own half, head whole and clear of the band: beside each other in a square, one over the other in a
    // vertical (Andrew and PM, 23 Dec 2026). Null when a head can't be placed: then both tiles whole, one over the other, as below.
    const two = twoOf(geo);
    const halves = two && halvesFor(two.pics, W, H, H - videoH, two.heads);
    if (two) faces = two.heads.flatMap((b, k) => (b ? [landsAt(b, halves ? halves[k] : wholeIn(k ? geo.right! : geo.left!, { x: 0, y: H - videoH + k * panel, w: W, h: panel }))] : []));
    const box =(b: { w: number; h: number; x: number; y: number }) =>
      `crop=${even(b.w)}:${even(b.h)}:${b.x}:${b.y},scale=${W}:${panel}:force_original_aspect_ratio=increase,crop=${W}:${panel},setsar=1`;
    chain.length = 0;
    if (halves) {
      const down = shape === "vertical", hw = even(halves[0].to.w), hh = even(halves[0].to.h);
      const part = (k: 0 | 1, i: string) => {
        // Somebody small on screen is enlarged up to four times: a finer filter and a light sharpen, or they look out of focus beside the other.
        const c = halves[k].crop;
        return `[${i}]crop=${even(c.w)}:${even(c.h)}:${over(halves[k], "x")}:${over(halves[k], "y")},scale=${hw}:${hh}${hh / c.h > 1.5 ? ":flags=lanczos,unsharp=5:5:0.7:3:3:0" : ""},setsar=1`;
      };
      // The thin line between them is the title band's navy.
      chain.push(`[0:v]split=2[l][rr]`, `${part(0, "l")},pad=${down ? W : W - hw}:${down ? videoH - hh : videoH}:0:0:color=#000741[top]`, `${part(1, "rr")}[bot]`, `[top][bot]${down ? "vstack" : "hstack"}=inputs=2[stage]`);
    } else if (two || (geo as { wholeTiles?: boolean }).wholeTiles) {
      // Our studio's tiles: each shown whole (its name card is in its lower corner, and a fill-crop cut it in half), over a
      // soft blur of itself where the half is taller than the tile.
      const whole = (b: { w: number; h: number; x: number; y: number }, i: string, o: string) => [
        `[${i}]crop=${even(b.w)}:${even(b.h)}:${b.x}:${b.y},split=2[${i}a][${i}b]`,
        `[${i}a]scale=${W}:${panel}:force_original_aspect_ratio=increase,crop=${W}:${panel},scale=${even(W / 8)}:${even(panel / 8)},boxblur=4:2,scale=${W}:${panel},setsar=1[${i}bg]`,
        `[${i}b]scale=${W}:${panel}:force_original_aspect_ratio=decrease,setsar=1[${i}fg]`,
        `[${i}bg][${i}fg]overlay=(W-w)/2:(H-h)/2[${o}]`,
      ];
      chain.push(`[0:v]split=2[l][rr]`, ...whole(geo.left, "l", "top"), ...whole(geo.right, "rr", "bot"), `[top][bot]vstack=inputs=2[stage]`);
    } else chain.push(
      `[0:v]split=2[l][rr]`,
      `[l]${box(geo.left)}[top]`,
      `[rr]${box(geo.right)}[bot]`,
      `[top][bot]vstack=inputs=2[stage]`,
    );
  } else if (words && camsOf(geo) && r) {
    // Each camera framed once, for the whole clip, and shown on its own frames exactly (Andrew's yes, 24 Dec 2026). All of them come out
    // of one stream in step, so a cut can't land a frame early or late.
    const cams = camsOf(geo)!, tail = ",format=yuv420p";
    chain.push(`[0:v]fps=${FPS},split=${cams.length}${cams.map((_, k) => `[v${k}]`).join("")}`);
    for (const [k, c] of cams.entries()) {
      const { crop, usual, theirs } = c[shape], fine = videoH / crop.h > 1.5 ? ":flags=lanczos,unsharp=5:5:0.7:3:3:0" : "", past = theirs && (await filled(`[v${k}]`, `[f${k}]`, crop, r, { w: W, h: videoH }, theirs.foot, fine));
      if (past) chain.push(...past, `[f${k}]null${tail}[s${k}]`);
      else if (usual) chain.push(...framedChain(`v${k}`, crop, c.focus, r, W, videoH, `s${k}`, tail));
      else chain.push(`[v${k}]crop=${even(crop.w)}:${even(crop.h)}:${Math.round(crop.x)}:${Math.round(crop.y)},scale=${W}:${videoH}${fine},setsar=1${tail}[s${k}]`);
    }
    cams.slice(1).forEach((c, k) => chain.push(`[${k ? `o${k}` : "s0"}][s${k + 1}]overlay=0:0:enable='${whenOn(c.on)}'[${k === cams.length - 2 ? "stage" : `o${k + 1}`}]`));
  } else if (words && shotsOf(geo)?.length && r) {
    // A show that cuts between cameras: reframe on the speaker at every cut.
    // Each shot is its own input (a seek into the same file), cropped and
    // joined end to end. One split of one input would have to hold every
    // frame of the later shots in memory until the earlier ones were done.
    const aspect = W / videoH;
    const shots = shotsOf(geo)!;
    shots.forEach((sh, k) => {
      const room = roomFor(geo, sh.focus, r);
      const f = sh.focus ? frameAround(sh.focus, room, aspect) : wholeHeight(room, aspect);
      shotInputs.push("-ss", String(m.startSec + sh.from), "-t", (sh.to - sh.from).toFixed(3), "-i", source);
      chain.push(...framedChain(`${k + 1}:v`, f, sh.focus, room, W, videoH, `s${k}`, ",fps=30,format=yuv420p"));
    });
    chain.push(`${shots.map((_, k) => `[s${k}]`).join("")}concat=n=${shots.length}:v=1:a=0[stage]`);
  } else if ((words || (geo as { keepWhole?: boolean } | undefined)?.keepWhole) && !focusOf(geo)) {
    // The whole picture over a blurred copy of itself, as Creatomate did it: a
    // room of people keeps all its people.
    chain.push(
      `[0:v]${cut}scale=${W}:${videoH}:force_original_aspect_ratio=increase,crop=${W}:${videoH},scale=${even(W / 8)}:${even(videoH / 8)},boxblur=4:2,scale=${W}:${videoH},setsar=1[bg]`,
      `[0:v]${cut}scale=${W}:${videoH}:force_original_aspect_ratio=decrease,setsar=1[fg]`,
      `[bg][fg]overlay=(W-w)/2:(H-h)/2[stage]`,
    );
  } else if (focusOf(geo) && r) {
    // One camera on a room: frame the speaker, not the whole table.
    const room = roomFor(geo, focusOf(geo), r);
    const f = frameAround(focusOf(geo)!, room, W / videoH);
    chain.push(...framedChain("0:v", f, focusOf(geo), room, W, videoH, "stage"));
  } else {
    // One camera: fill the frame and let the sides go. A single speaker sits
    // in the middle of their own shot, so the edges are wall.
    chain.push(
      `[0:v]${cut}scale=${W}:${videoH}:force_original_aspect_ratio=increase,crop=${W}:${videoH},setsar=1[stage]`,
    );
  }

  const args = ["-ss", String(m.startSec), "-t", dur, "-i", source, ...shotInputs];
  const inputs = () => args.filter((a) => a === "-i").length;
  let last = "[stage]";
  if (band) {
    const idx = inputs();
    args.push("-i", band.file);
    chain.push(`[stage]pad=${W}:${H}:0:${band.height}:color=#000741[padded]`);
    chain.push(`[padded][${idx}:v]overlay=0:0[banded]`);
    last = "[banded]";
  }

  const line = shape === "wide" && faces.length > 0 && style?.pos == null;
  const usual = captionLayout(shape, W, H, line ? { scale: style?.scale || 1, pos: null, line } : style, band?.height ?? 0), free = spot(usual.h, usual.y + usual.h / 2);
  const under = few.length && style?.pos == null ? wideClear(few, H, usual.h, captionLayout(shape, W, H, { scale: style?.scale || 1, pos: null, line: true }).h, usual.y + usual.h / 2) : null;
  const look = free ? { scale: (style?.scale || 1) * free.scale, pos: free.centre / H, line } : under ? { scale: style?.scale || 1, pos: under.centre / H, line: under.line } : style;
  const track = words && dir ? await captionTrack(words, shape, W, H, m.endSec - m.startSec, path.join(dir, `words-${shape}`), look, band?.height ?? 0) : null;
  if (words) {
    if (track) {
      const idx = inputs();
      args.push("-f", "concat", "-safe", "0", "-i", track.list);
      chain.push(`[${idx}:v]format=rgba[words]`, `${last}[words]overlay=0:${track.y}:eof_action=pass:format=auto[v]`);
    } else {
      chain.push(`${last}null[v]`);
    }
  }

  // Burned in, not a sidecar. Most of these are watched with the sound off,
  // and a clip nobody can read is a clip nobody finishes. Sized against a
  // fixed PlayRes so the same style lands identically at 1080x1920 and
  // 1920x1080 instead of being tiny in one of them.
  // Each caption is its own overlay, switched on for the seconds it belongs
  // to. Forty is the cap: a filter graph of a few dozen overlays is nothing,
  // a few hundred is a parser that takes longer than the encode.
  const caps = words ? [] : splitCaptions((captions ?? []).filter((c) => c.text.trim()), W, H).slice(0, 40);
  if (words) {
    // Drawn above.
  } else if (caps.length && dir) {
    let prev = last;
    for (let i = 0; i < caps.length; i++) {
      const c = caps[i];
      const { buf, h: ch } = await captionPng(c.text, W, H);
      const f = path.join(dir, `cap-${shape}-${i}.png`);
      await fs.writeFile(f, buf);
      args.push("-i", f);
      const idx = inputs() - 1;
      const from = Math.max(0, c.startSec - m.startSec).toFixed(2);
      const to = Math.max(0, c.endSec - m.startSec).toFixed(2);
      const low = H - Math.round(H * 0.055) - ch, clear = spot(ch, low + ch / 2) ?? (few.length && style?.pos == null ? wideClear(few, H, ch, ch, low + ch / 2) : null);
      const y = clear ? Math.round(clear.centre - ch / 2) : low;
      const label = i === caps.length - 1 ? "[v]" : `[c${i}]`;
      chain.push(`${prev}[${idx}:v]overlay=(W-w)/2:${y}:enable='between(t,${from},${to})'${label}`);
      prev = `[c${i}]`;
    }
  } else {
    chain.push(`${last}null[v]`);
  }

  args.push(
    "-filter_complex",
    chain.join(";"),
    "-map",
    "[v]",
    "-map",
    "0:a?",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "21",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    out,
  );
  await ffmpeg(args);
}

// ---------------------------------------------------------------------------
// The transcript
// ---------------------------------------------------------------------------

/** Does the live transcript actually cover this segment, or did captions drop out? */
export function transcriptCovers(lines: Line[], durationSec: number): boolean {
  if (lines.length < 5) return false;
  const spoken = lines.reduce((n, l) => n + Math.max(0, l.endSec - l.startSec), 0);
  // A conversation is speech more often than not. Under a fifth means the
  // captioner was down for most of it and the picks would be built on a gap.
  return spoken > durationSec * 0.2;
}

/**
 * Transcribe with ElevenLabs Scribe.
 *
 * Preferred over Deepgram for a finished file, on evidence rather than
 * reputation: run over 90 seconds of a real two-person episode it kept every
 * filler with a timestamp, diarised both speakers, timed all 381 tokens, and
 * came back in 2.5 seconds. Deepgram does the first three too.
 *
 * What decided it is the fourth thing. Scribe marks false starts with a
 * trailing hyphen — "honest-", "A-", "ex-" — nine of them in that ninety
 * seconds, each with a start and end. Deepgram tags seven filler tokens and
 * nothing else, so cutting false starts there means an LLM pass over the
 * transcript guessing at what got abandoned. Here it is a field.
 *
 * Deepgram keeps the live captions: that is a streaming job with an official
 * LiveKit plugin already wired, and a different problem from reading a file.
 */
/** Word timings from the last Scribe read of each file. */
const scribeWordsFor = new Map<string, Word[]>();

/**
 * Each word of one moment, timed from the start of the clip, for the animated
 * captions. From the Scribe read of the whole file when the job made one;
 * otherwise Scribe on just this moment's sound (a few seconds, a cent or two);
 * and if that can't be had, the transcript lines' words spread over each
 * line's time by length — close, not exact.
 */
const guessed = new WeakSet<TimedWord[]>();
export async function momentWords(source: string, m: Moment, within: Line[], dir: string): Promise<TimedWord[]> {
  const len = m.endSec - m.startSec;
  const inMoment = (ws: Word[], offset: number) =>
    ws.filter((w) => (w.type ?? "word") === "word" && w.end - offset > 0 && w.start - offset < len)
      .map((w) => ({ text: w.text, start: Math.max(0, w.start - offset), end: Math.min(len, w.end - offset) }));
  const whole = scribeWordsFor.get(source);
  if (whole?.length) return inMoment(whole, m.startSec);
  if ((process.env.ELEVENLABS_API_KEY || "").trim()) {
    try {
      const sub = path.join(dir, `words-${Math.round(m.startSec)}`);
      await fs.mkdir(sub, { recursive: true });
      const audio = path.join(sub, "moment.m4a");
      await run("ffmpeg", ["-y", "-v", "error", "-ss", String(m.startSec), "-t", len.toFixed(2), "-i", source, "-vn", "-c:a", "aac", "-b:a", "96k", audio]);
      await transcribeWithScribe(audio, sub);
      const got = inMoment(scribeWordsFor.get(audio) ?? [], 0);
      scribeWordsFor.delete(audio);
      if (got.length) return got;
    } catch (err) {
      console.warn(`   word timings from Scribe failed (${(err as Error).message}); spreading the transcript instead`);
    }
  }
  const spread = within.flatMap((l) => {
    const ws = l.text.split(/\s+/).filter(Boolean);
    const total = ws.reduce((n, w) => n + w.length + 1, 0) || 1;
    let at = l.startSec - m.startSec;
    const span = Math.max(0.1, l.endSec - l.startSec);
    return ws.map((w) => {
      const d = span * ((w.length + 1) / total);
      const out = { text: w, start: at, end: at + d };
      at += d;
      return out;
    });
  }).filter((w) => w.end > 0 && w.start < len).map((w) => ({ ...w, start: Math.max(0, w.start), end: Math.min(len, w.end) }));
  // Close, not exact: used now, and never kept for the next time.
  guessed.add(spread);
  return spread;
}

/** Kept for when the clip is made again (server/clipWords.ts), once it's safely in. A problem here never costs them the clip. */
async function keepHeard(which: { clipId: number } | { recordingId: number; startSec: number; endSec: number }, words: Saved | null): Promise<void> {
  if (words) await api("POST", "/api/agent/clip-words", { ...which, words }).catch((err) => console.warn(`words not kept: ${(err as Error).message.slice(0, 160)}`));
}
/**
 * The words of a clip that's made again: the ones it had (Andrew's yes, 24 Dec 2026). Made longer: those, and the new seconds as heard
 * now. None kept, or we can't ask: heard afresh, as before. keep: what to save afterwards, when there's something new.
 */
export async function sameWords(clipId: number, from: number, to: number, hear: () => Promise<TimedWord[]>): Promise<{ words: TimedWord[]; keep: Saved | null }> {
  let asked = true;
  const had = await api<{ words?: unknown }>("GET", `/api/agent/clip-words?clipId=${clipId}`).then((r) => savedOf(r.words), (err) => { asked = false; console.warn(`[clip ${clipId}] kept words not read: ${(err as Error).message.slice(0, 160)}`); return null; });
  const same = wordsIn(had, from, to);
  if (same) return { words: same, keep: null };
  const heard = await hear();
  if (guessed.has(heard) || !asked) return { words: heard, keep: null };
  const words = joinWords(had, heard, from, to);
  return { words, keep: toSave(words, from, to) };
}

/**
 * A name the host corrected ("Fix a name"): the speech-to-text pass spells it a few ways, so the saved spelling is
 * swapped in for each wrong one in the words that get burned in. A whole word, any capitals; ALL CAPS stays ALL CAPS.
 * Punctuation riding on the word stays where it was.
 */
export function fixNameIn(words: TimedWord[], fix?: { to: string; from: string[] } | null): TimedWord[] {
  const from = (fix?.from ?? []).filter((v) => v && v !== fix?.to);
  if (!fix?.to || !from.length) return words;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${from.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}\\p{N}])`, "giu");
  return words.map((w) => ({ ...w, text: w.text.replace(re, (m) => (m === fix.to ? m : m.length > 1 && m === m.toUpperCase() && m !== m.toLowerCase() ? fix.to.toUpperCase() : fix.to)) }));
}

/** Every correction of the show's spelling list, word by word (a correction of a few words is for the lines below). */
export function fixAllIn(words: TimedWord[], fixes?: { to: string; from: string[] }[] | null): TimedWord[] {
  return (fixes ?? []).reduce((w, f) => fixNameIn(w, f), words);
}

/** The show's spelling list on transcript lines: whole words or phrases, any capitals; ALL CAPS stays ALL CAPS. */
export function fixLinesIn(lines: Line[], fixes?: { to: string; from: string[] }[] | null): Line[] {
  const list = (fixes ?? []).map((f) => ({ to: f.to, from: f.from.filter((v) => v && v !== f.to) })).filter((f) => f.to && f.from.length);
  if (!list.length) return lines;
  const res = list.map((f) => ({ f, re: new RegExp(`(?<![\\p{L}\\p{N}])(?:${f.from.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}\\p{N}])`, "giu") }));
  return lines.map((l) => {
    let text = l.text;
    for (const { f, re } of res) text = text.replace(re, (m) => (m === f.to ? m : m.length > 1 && m === m.toUpperCase() && m !== m.toLowerCase() ? f.to.toUpperCase() : f.to));
    return text === l.text ? l : { ...l, text };
  });
}

/**
 * Carry on with the cleaned video in place of the original. Its word times were read before the cuts, so they go too:
 * the captions read the clean file again (about a cent), or they run late by everything cut so far, 2.3 s by the end
 * of a 44-second clip (21 Dec).
 */
export async function useClean(source: string, cleanFile: string): Promise<void> {
  await fs.copyFile(cleanFile, source);
  scribeWordsFor.delete(source);
}

/** Word timings for a file: from the Scribe read the job already made, or a fresh one. */
export async function wordsFor(file: string, dir: string): Promise<Word[]> {
  if (!scribeWordsFor.has(file)) await transcribeWithScribe(file, dir);
  return scribeWordsFor.get(file) ?? [];
}

export async function transcribeWithScribe(file: string, dir: string): Promise<Line[]> {
  const key = (process.env.ELEVENLABS_API_KEY || "").trim();
  if (!key) throw new Error("ELEVENLABS_API_KEY is not set.");

  // Compressed, not raw. Twenty minutes of 16kHz mono wav is ~38MB and the
  // upload was taking minutes on a domestic connection — far longer than the
  // recognition itself, which ran 90 seconds of audio in 2.1. Mono mp3 at 48k
  // is about a fifth the size and speech recognition cannot tell the
  // difference; the models are trained on worse.
  const audio = path.join(dir, "scribe.mp3");
  await ffmpeg(["-i", file, "-ac", "1", "-ar", "16000", "-b:a", "48k", "-vn", audio]);

  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(await fs.readFile(audio))], { type: "audio/mpeg" }), "audio.mp3");
  form.append("model_id", "scribe_v1");
  form.append("diarize", "true");
  form.append("timestamps_granularity", "word");

  const mb = ((await fs.stat(audio)).size / 1048576).toFixed(1);
  console.log(`   uploading ${mb}MB to Scribe…`);
  const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
    method: "POST",
    headers: { "xi-api-key": key },
    body: form,
  });
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 200)}`);

  const body = (await res.json()) as {
    words?: { text: string; start: number; end: number; type: string; speaker_id?: string }[];
  };
  // Kept per word for cleaning the episode, which cuts inside lines.
  scribeWordsFor.set(file, (body.words ?? []).map((w) => ({ text: w.text, start: w.start, end: w.end, type: w.type })));

  // Scribe answers per word; the picker and the .srt both want spoken lines.
  // Broken on a speaker change, on sentence-ending punctuation, or on a pause
  // long enough to be a new thought — which is what a caption line is.
  const lines: Line[] = [];
  let cur: Line | null = null;
  for (const w of body.words ?? []) {
    if (w.type !== "word") continue;
    const speaker = w.speaker_id ?? "";
    const gap = cur ? w.start - cur.endSec : 0;
    if (!cur || speaker !== cur.speaker || gap > 0.8 || cur.text.length > 180) {
      if (cur) lines.push(cur);
      cur = { speaker, text: w.text, startSec: w.start, endSec: w.end };
    } else {
      cur.text += ` ${w.text}`;
      cur.endSec = w.end;
    }
    if (/[.!?]$/.test(w.text) && cur.text.length > 40) {
      lines.push(cur);
      cur = null;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Transcribe with Deepgram, which is what the live captions already use.
 *
 * The clipper was written to lean on the transcript the captions agent leaves
 * behind, and to fall back to whisper.cpp when there isn't one. But there is
 * never one for a file that didn't go out live — an old episode, a staged
 * test — and whisper means a 150MB model on the host before anything runs.
 * The same key that captions the show can read a file in one request.
 *
 * utterances=true is the point: it returns speech segments with start and end
 * times, which is exactly the shape the clip picker needs. A word-level
 * transcript would have to be re-grouped into sentences here, badly.
 */
async function transcribeWithDeepgram(file: string, dir: string): Promise<Line[]> {
  const key = (process.env.DEEPGRAM_API_KEY || "").trim();
  if (!key) throw new Error("DEEPGRAM_API_KEY is not set.");

  // Mono 16k is all speech recognition uses, and it makes a 400MB video into
  // a few megabytes of upload.
  const wav = path.join(dir, "dg.mp3");
  await ffmpeg(["-i", file, "-ac", "1", "-ar", "16000", "-b:a", "48k", "-vn", wav]);

  const q = new URLSearchParams({ model: "nova-3", smart_format: "true", utterances: "true", diarize: "true", mip_opt_out: "true" });
  const res = await fetch(`https://api.deepgram.com/v1/listen?${q}`, {
    method: "POST",
    headers: { authorization: `Token ${key}`, "content-type": "audio/mpeg" },
    body: await fs.readFile(wav),
  });
  if (!res.ok) throw new Error(`Deepgram ${res.status}: ${(await res.text()).slice(0, 200)}`);

  const body = (await res.json()) as {
    results?: { utterances?: { start: number; end: number; transcript: string; speaker?: number }[] };
  };
  const utterances = body.results?.utterances ?? [];
  return utterances
    .filter((u) => u.transcript?.trim())
    .map((u) => ({
      speaker: typeof u.speaker === "number" ? `Speaker ${u.speaker + 1}` : "",
      text: u.transcript.trim(),
      startSec: u.start,
      endSec: u.end,
    }));
}

/** Last resort: transcribe the file here. Needs whisper-cli on the host. */
export async function transcribeLocally(file: string, dir: string): Promise<Line[]> {
  const wav = path.join(dir, "audio.wav");
  await ffmpeg(["-i", file, "-ac", "1", "-ar", "16000", "-vn", wav]);
  const base = path.join(dir, "whisper");
  // whisper.cpp's -m takes a path to a .bin, not a model name: the old default
  // of "base.en" could never resolve, so this branch has only ever failed.
  const model = process.env.WHISPER_MODEL;
  if (!model) {
    throw new Error(
      "No live transcript, and WHISPER_MODEL is not set. Point it at a whisper.cpp model file " +
        "(e.g. ggml-base.en.bin) to transcribe here instead.",
    );
  }
  await run("whisper-cli", ["-m", model, "-f", wav, "-ocsv", "-of", base]);
  const csv = await fs.readFile(`${base}.csv`, "utf8");
  return csv
    .split("\n")
    .slice(1)
    .map((row) => {
      const m = row.match(/^(\d+),(\d+),"?(.*?)"?$/);
      if (!m) return null;
      return { speaker: "", text: m[3].trim(), startSec: Number(m[1]) / 1000, endSec: Number(m[2]) / 1000 };
    })
    .filter((l): l is Line => Boolean(l && l.text));
}

function transcriptText(lines: Line[]): string {
  return lines
    .map((l) => `[${Math.floor(l.startSec)}] ${l.speaker ? `${l.speaker}: ` : ""}${l.text}`)
    .join("\n")
    .slice(0, 180_000);
}

export function srt(lines: Line[], offset: number): string {
  const stamp = (s: number) => {
    const ms = Math.max(0, Math.round(s * 1000));
    const h = String(Math.floor(ms / 3600000)).padStart(2, "0");
    const m = String(Math.floor((ms % 3600000) / 60000)).padStart(2, "0");
    const sec = String(Math.floor((ms % 60000) / 1000)).padStart(2, "0");
    return `${h}:${m}:${sec},${String(ms % 1000).padStart(3, "0")}`;
  };
  return lines
    .map((l, i) => `${i + 1}\n${stamp(l.startSec - offset)} --> ${stamp(l.endSec - offset)}\n${l.text}\n`)
    .join("\n");
}

/**
 * The same words as an ASS file, for burning in.
 *
 * SRT plus ffmpeg's force_style was the obvious route and it does not survive
 * contact with the filter parser: the commas inside a style string are read as
 * filter separators, so the graph fails to build. Escaping them is possible
 * and miserable. An ASS file carries its own style block instead, which means
 * no escaping, and — the part that actually matters — PlayResX/Y let the type
 * be sized against the canvas. Fontsize 78 is 78 units of a 1920-tall frame
 * here, not a number libass has to guess a scale for.
 *
 * Two lines at a time, because three lines of burned-in caption covers a face.
 */
export function assSubtitles(lines: Line[], offset: number, W: number, H: number): string {
  const stamp = (s: number) => {
    const cs = Math.max(0, Math.round(s * 100));
    const h = Math.floor(cs / 360000);
    const m = Math.floor((cs % 360000) / 6000);
    const sec = Math.floor((cs % 6000) / 100);
    return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
  };
  // Sized off the frame so a vertical and a wide clip read the same.
  const font = Math.round(H * 0.041);
  const margin = Math.round(W * 0.07);
  // Sat above the lower edge, and higher still on a stacked vertical so it
  // does not land across the bottom speaker's mouth.
  const marginV = H > W ? Math.round(H * 0.06) : Math.round(H * 0.05);

  const head = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${W}`,
    `PlayResY: ${H}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    // White on a heavy black outline: legible over a bright shirt and over a
    // dark wall without a box, which is the short-form house style everywhere.
    `Style: Cap,Helvetica,${font},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,${Math.round(font * 0.14)},0,2,${margin},${margin},${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ].join("\n");

  const events = lines
    .map((l) => {
      const text = l.text.replace(/[\r\n]+/g, " ").replace(/\{/g, "(").replace(/\}/g, ")").trim();
      if (!text) return "";
      return `Dialogue: 0,${stamp(l.startSec - offset)},${stamp(l.endSec - offset)},Cap,,0,0,0,,${text}`;
    })
    .filter(Boolean)
    .join("\n");

  return `${head}\n${events}\n`;
}

// ---------------------------------------------------------------------------
// Choosing the moments
// ---------------------------------------------------------------------------

const PICK_TOOL = {
  name: "pick_moments",
  description: "Return the moments from this segment that are worth posting on their own.",
  input_schema: {
    type: "object" as const,
    properties: {
      moments: {
        type: "array",
        items: {
          type: "object",
          properties: {
            title: { type: "string", description: "Six words at most. What happens, not a label." },
            caption: { type: "string", description: "One or two sentences to post with it, in the host's register." },
            reason: { type: "string", description: "Why this stands alone, in one sentence, for the host to judge." },
            startSec: { type: "number" },
            endSec: { type: "number" },
          },
          required: ["title", "caption", "reason", "startSec", "endSec"],
        },
      },
    },
    required: ["moments"],
  },
};

export async function pickMoments(job: Job, lines: Line[]): Promise<Moment[]> {
  const key = process.env.ANTHROPIC_API_KEY;
  // How many: the plan's (Pro makes 6), else CLIP_COUNT.
  const more = job.options?.more;
  const n = more ? Math.min(8, more.count) : job.clipCount && job.clipCount > 0 ? Math.min(12, job.clipCount) : WANTED;
  const avoid = more?.avoid ?? [];
  const clear = (m: Moment) => !avoid.some(([a, b]) => m.startSec < b && m.endSec > a);
  // Room "Mark a clip" (20 Nov): the host pressed it live, just after something worth keeping. Each mark
  // asks for a clip of the thought ending at or near it; they come first, inside the usual count.
  const marks = more ? [] : (job.options?.marks ?? []).filter((s) => Number.isFinite(s) && s >= 0 && s <= job.durationSec + 5).sort((a, b) => a - b);
  if (!key) {
    console.warn("   ANTHROPIC_API_KEY isn't set on this worker: rough cuts by speech density, with first-words titles");
    return withMarks(null, job, lines, densestStretches(lines, n, "no-key"), marks, n);
  }

  const client = new Anthropic({ apiKey: key, timeout: 5 * 60_000, maxRetries: 1 });
  const prompt = `You are cutting clips from one segment of a 24-hour podcastathon for the military and veteran community.

Show: ${job.show}${job.host ? `\nHost: ${job.host}` : ""}
Segment length: ${Math.round(job.durationSec)} seconds.

Below is the transcript, each line prefixed with its offset in seconds from the start of the recording.

Pick the ${n} strongest moments to post on their own. What makes a moment strong here:

- It is a story, a turn, or a claim someone would repeat — not an introduction, not a sign-off, not housekeeping.
- It stands up with no setup. Someone who has never heard of this show understands it cold.
- It starts on the first word of the thought and ends on the last. Do not start mid-sentence.
- Between ${MIN_SEC} and ${MAX_SEC} seconds.
- Moments do not overlap.

This community's stories carry real weight. Do not pick a moment because it sounds dramatic out of context, and do not write a caption that makes someone's service or loss into bait. Write the caption the way the host would say it.

If the segment genuinely has fewer than ${n} moments that stand alone, return fewer. Returning two good ones is better than four with filler.${marks.length ? `

The host pressed "Mark a clip" while recording at these times, when something worth keeping was happening:
${marks.map((s) => `- ${Math.round(s)}s`).join("\n")}

For each mark, include the clip of the complete thought around it: usually from about 20 seconds before the mark to about 40 seconds after, following the same rules (first word to last, ${MIN_SEC} to ${MAX_SEC} seconds, the mark inside the clip). Marks close together may share one clip. Marked moments are on top of the ${n}: pick the ${n} strongest other moments as well.` : ""}${avoid.length ? `

These moments already have clips. Pick different ones that do not overlap them:
${avoid.map(([a, b]) => `- ${Math.round(a)}s to ${Math.round(b)}s`).join("\n")}` : ""}

Transcript:
${transcriptText(lines)}`;

  // Room to think over a long transcript. At 4,000 the thinking on a
  // half-hour episode used the budget up and the list came back cut off —
  // empty — so a whole episode got no clips. Twice before giving up.
  // A third try without thinking: when the thinking has used the budget twice, a
  // plain answer beats falling back to rough cuts with first-words titles.
  let raw: unknown = [];
  for (let attempt = 1; attempt <= 3; attempt++) {
    const plain = attempt === 3;
    const res = await client.messages.create({
      model: "claude-opus-5",
      max_tokens: plain ? 8000 : 16000,
      ...(plain ? {} : { thinking: { type: "adaptive" as const } }),
      tools: [PICK_TOOL],
      tool_choice: plain ? { type: "tool", name: "pick_moments" } : { type: "auto" },
      messages: [{ role: "user", content: plain ? prompt : `${prompt}

Answer with the pick_moments tool.` }],
    }).catch((err: Error) => {
      // Out of credit isn't a bad answer to work around: rough cuts with first-words titles are what
      // Andrew called "not good" (7 Oct). Stop with a reason; the clips are re-made once it's topped up.
      if (/credit balance/i.test(err.message)) throw new Error("Clips are paused on our side for a moment. We'll make these as soon as we're back.");
      console.warn(`   the pick failed (${err.message})${attempt < 3 ? " — asking again" : ""}`); return null;
    });
    if (!res) continue;
    const use = res.content.find((c) => c.type === "tool_use");
    if (!use || use.type !== "tool_use") {
      console.warn(`   no pick came back (stop: ${res.stop_reason})${attempt < 3 ? " — asking again" : ""}`);
      continue;
    }
    // The list sometimes comes back as a JSON string rather than an array.
    raw = (use.input as { moments?: unknown }).moments ?? [];
    if (typeof raw === "string") {
      try { raw = JSON.parse(raw); } catch { raw = []; }
    }
    if (!Array.isArray(raw)) raw = [];
    if ((raw as unknown[]).length) break;
    console.warn(`   the pick came back empty (stop: ${res.stop_reason})${attempt < 3 ? " — asking again" : ""}`);
  }
  if (!(raw as unknown[]).length) return more ? [] : withMarks(client, job, lines, await titled(client, job, lines, densestStretches(lines, n, "no-answer")), marks, n);
  const moments = (raw as Moment[]).map((m) => ({
    // A quote the model wrapped twice (""You think you have nothing to give"", 8 Oct) keeps one pair:
    // a quoted line is often the point of the title ("My only skill is killing people").
    title: String(m.title ?? "").trim().replace(/^(["“”]\s*){2,}/, "\"").replace(/(\s*["“”]){2,}$/, "\"").slice(0, 120),
    caption: String(m.caption ?? "").slice(0, 400),
    reason: String(m.reason ?? "").slice(0, 400),
    startSec: Math.max(0, Math.floor(Number(m.startSec))),
    endSec: Math.ceil(Number(m.endSec)),
  }));
  return marks.length ? withMarks(client, job, lines, moments.filter(clear), marks, n) : sane(moments.filter(clear), job.durationSec, n);
}

/** Marks pressed within 30 s of each other are one moment (the first press). */
export function markGroups(marks: number[]): number[] {
  const out: number[] = [];
  for (const m of [...marks].filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b)) if (!out.length || m - out[out.length - 1] >= 30) out.push(m);
  return out;
}

/**
 * A marked moment cut from the transcript: about 20 s before the press to 40 s after (PM for Andrew, 25 Nov), each end on
 * a sentence edge: it starts where the line in progress then starts, ends where the last line begun by then ends.
 */
export function markWindow(mark: number, lines: Line[], durationSec: number): { startSec: number; endSec: number } {
  const ls = lines.filter((l) => l.endSec > l.startSec).sort((a, b) => a.startSec - b.startSec);
  const want0 = Math.max(0, mark - 20), want1 = mark + 40;
  const first = ls.find((l) => l.endSec > want0 && l.startSec < mark + 5);
  let start = first ? Math.min(first.startSec, mark) : want0;
  // A long line already under way well before: start on the next one instead, if that's still before the press.
  if (first && want0 - first.startSec > 10) { const nx = ls.find((l) => l.startSec >= want0 && l.startSec <= mark); if (nx) start = nx.startSec; }
  const ending = ls.filter((l) => l.startSec < want1 && l.endSec > start);
  let end = ending.length ? ending[ending.length - 1].endSec : want1;
  // Too long: end on an earlier sentence, never before the press.
  while (end - start > MAX_SEC) {
    const earlier = ending.filter((l) => l.endSec < end && l.endSec >= Math.max(mark + 5, start + MIN_SEC)).pop();
    if (!earlier) { end = start + MAX_SEC; break; }
    end = earlier.endSec;
  }
  const cap = durationSec > 0 ? durationSec : end;
  if (end - start < MIN_SEC) end = start + MIN_SEC;
  if (end > cap) { end = cap; start = Math.max(0, Math.min(start, end - MIN_SEC)); }
  return { startSec: Math.max(0, Math.floor(start)), endSec: Math.ceil(end) };
}

/**
 * Every mark gets its clip, labelled with it, on top of the usual ones (PM for Andrew, 25 Nov): a picked moment that holds
 * the press becomes it, else one is cut from the transcript around it. Marked first, then the rest, up to 12.
 */
export async function withMarks(client: Anthropic | null, job: Job, lines: Line[], picked: Moment[], marks: number[], n: number): Promise<Moment[]> {
  const groups = markGroups(marks);
  const rest = sane([...picked], job.durationSec, 12);
  if (!groups.length) return rest.slice(0, n);
  const over = (a: { startSec: number; endSec: number }, b: { startSec: number; endSec: number }) => a.startSec < b.endSec && a.endSec > b.startSec;
  const off = (m: Moment, g: number) => (g < m.startSec ? m.startSec - g : g > m.endSec ? g - m.endSec : 0);
  const used = new Set<Moment>();
  const marked: Moment[] = [];
  const built: Moment[] = [];
  for (const g of groups) {
    const hit = rest.filter((m) => !used.has(m) && g >= m.startSec - 5 && g <= m.endSec + 20).sort((a, b) => off(a, g) - off(b, g))[0];
    if (hit) { used.add(hit); marked.push({ ...hit, markSec: g }); continue; }
    const w = markWindow(g, lines, job.durationSec);
    if (marked.some((k) => over(w, k))) continue; // a press right after another's clip: that clip already holds it
    const said = lines.filter((l) => l.endSec > w.startSec && l.startSec < w.endSec).map((l) => l.text).join(" ");
    const m: Moment = { title: roughTitle(said), caption: "", reason: "You marked this moment while recording.", ...w, markSec: g };
    built.push(m);
    marked.push(m);
  }
  if (built.length && client) {
    const named = await titled(client, job, lines, built);
    built.forEach((m, i) => { m.title = named[i]?.title || m.title; });
  }
  const others = rest.filter((m) => !used.has(m) && !marked.some((k) => over(m, k)));
  console.log(`   marks: ${groups.length} → ${marked.length} marked clip${marked.length === 1 ? "" : "s"} (${built.length} cut around the press)`);
  return [...marked, ...others.slice(0, n)].slice(0, 12);
}

/**
 * Without a model: the stretches where the most is being said.
 *
 * Word density is a poor proxy for "worth watching" and this is not pretending
 * otherwise — it exists so a missing API key degrades the clips rather than
 * dropping the whole job on the floor.
 */
/**
 * Real headlines for rough cuts. When the picker never answered, the stretches are chosen by
 * speech density, and their first words make a poor title ("A Chevelle? An Evella. Or Impala. It")
 * that ends up burned into the video. One quick call titles them all from what's said in each;
 * if that fails too, the first-words title stays.
 */
async function titled(client: Anthropic, job: Job, lines: Line[], moments: Moment[]): Promise<Moment[]> {
  if (!moments.length) return moments;
  const said = moments.map((m, i) => `Clip ${i + 1}:\n${lines.filter((l) => l.startSec >= m.startSec && l.endSec <= m.endSec).map((l) => l.text).join(" ").slice(0, 2500)}`).join("\n\n");
  try {
    const res = await client.messages.create({
      model: "claude-sonnet-5",
      max_tokens: 800,
      system: "You title short video clips from military and veteran podcasts. Each title is 4 to 7 words, says what happens or the claim made, reads cleanly on a phone, and would make someone stop scrolling without being bait. Never turn someone's service, injury or loss into a hook. No quotation marks, no emoji, no hashtags, no trailing punctuation. Use only what is said.",
      tools: [{ name: "titles", description: "One title per clip, in order.", input_schema: { type: "object" as const, properties: { titles: { type: "array", items: { type: "string" } } }, required: ["titles"] } }],
      tool_choice: { type: "tool", name: "titles" },
      messages: [{ role: "user", content: `${job.show ? `Show: ${job.show}\n` : ""}${said}\n\nTitle each clip.` }],
    });
    const use = res.content.find((c) => c.type === "tool_use");
    const titles = use && use.type === "tool_use" ? ((use.input as { titles?: unknown }).titles as unknown[] | undefined) ?? [] : [];
    const out = moments.map((m, i) => {
      const t = String(titles[i] ?? "").replace(/^["'“]|["'”]$/g, "").replace(/[.!?,;:]+$/, "").trim();
      return t && t.split(/\s+/).length <= 10 ? { ...m, title: t.slice(0, 90) } : m;
    });
    console.log(`   titled ${out.filter((m, i) => m.title !== moments[i].title).length} of ${moments.length} rough cuts`);
    return out;
  } catch (err) {
    console.warn(`   couldn't title the rough cuts (${(err as Error).message}); keeping their first words`);
    return moments;
  }
}

/** A title from what was said: seven words, no fillers or false starts, a capital, no trailing comma. */
export function roughTitle(text: string): string {
  const words = text.split(/\s+/).filter((w) => w && !/-$/.test(w) && !/^(um+|uh+|erm*|ah+|hmm+|mm+|so|and|but|like)[,.!?]*$/i.test(w)).slice(0, 7);
  const t = words.join(" ").replace(/[,;:]+$/, "");
  return t ? t[0].toUpperCase() + t.slice(1) : "Clip";
}

export function densestStretches(lines: Line[], n = WANTED, why: "no-key" | "no-answer" = "no-key"): Moment[] {
  if (lines.length === 0) return [];
  const WINDOW = 45;
  const end = Math.max(...lines.map((l) => l.endSec));
  const scored: Moment[] = [];
  for (let t = 0; t + WINDOW <= end; t += 15) {
    const inWindow = lines.filter((l) => l.startSec >= t && l.endSec <= t + WINDOW);
    const words = inWindow.reduce((n, l) => n + l.text.split(/\s+/).length, 0);
    if (words < 40) continue;
    scored.push({
      // The first words said, without the ums and false starts ("Uh, there's…").
      title: roughTitle(inWindow.map((l) => l.text).join(" ")),
      caption: "",
      reason: why === "no-key" ? "Picked by speech density: this worker has no AI key, so this is a rough cut." : "Picked by speech density: the AI didn't answer, so this is a rough cut.",
      startSec: Math.floor(t),
      endSec: Math.ceil(t + WINDOW),
    });
    // @ts-expect-error carried only for the sort below
    scored[scored.length - 1]._words = words;
  }
  return scored
    .sort((a, b) => ((b as never as { _words: number })._words ?? 0) - ((a as never as { _words: number })._words ?? 0))
    .filter((m, i, all) => all.slice(0, i).every((o) => m.startSec >= o.endSec || m.endSec <= o.startSec))
    .slice(0, n)
    .sort((a, b) => a.startSec - b.startSec);
}

/** Refuse anything that would cut badly, rather than rendering it and finding out. */
export function sane(moments: Moment[], durationSec: number, n = WANTED): Moment[] {
  const kept: Moment[] = [];
  for (const m of moments.sort((a, b) => a.startSec - b.startSec)) {
    const start = Math.max(0, m.startSec);
    const end = Math.min(durationSec || m.endSec, m.endSec);
    let len = end - start;
    let stop = end;
    // Too long is trimmed, not thrown away: a good moment that runs over is
    // still a better clip than none, and asked for one the model tends long.
    if (Number.isFinite(len) && len > MAX_SEC + 15) {
      console.warn(`   "${m.title}" ran ${Math.round(len)}s — trimmed to ${MAX_SEC}s`);
      stop = start + MAX_SEC;
      len = MAX_SEC;
    }
    if (!Number.isFinite(len) || len < MIN_SEC) { console.warn(`   dropped "${m.title}": ${Math.round(len)}s`); continue; }
    if (kept.some((k) => start < k.endSec && stop > k.startSec)) { console.warn(`   dropped "${m.title}": overlaps`); continue; }
    if (!m.title.trim()) continue;
    kept.push({ ...m, startSec: start, endSec: stop });
  }
  return kept.slice(0, n);
}

// ---------------------------------------------------------------------------
// One job
// ---------------------------------------------------------------------------

/** PUT a big file with curl (streams from disk; Node would hold it all in memory). */
async function uploadBig(file: string, contentType: string): Promise<string> {
  const signed = await api<{ uploadUrl: string; storageKey: string }>("POST", "/api/agent/clean-files/upload-url", { name: path.basename(file) });
  // -T streams the file; --data-binary @file read the whole episode into memory first.
  await run("curl", ["-s", "-f", "--retry", "5", "--retry-all-errors", "--retry-delay", "3", "-X", "PUT", "-T", file, signed.uploadUrl, "-H", `content-type: ${contentType}`]);
  return signed.storageKey;
}

/**
 * The whole episode with the ums, false starts and dead air taken out — the
 * podcast (MP3) and the video (720p MP4). Cuts come from the word timings and
 * are placed on the audio itself (see agent/refine.ts: the timings alone run
 * late). Runs after the clips and never fails the job: a podcaster who gets
 * their clips and no clean episode has lost nothing they had.
 */
async function cleanEpisode(job: Job, source: string, dir: string, keepVideo?: string): Promise<{ start: number; end: number }[] | null> {
  if ((process.env.CLEAN_EPISODE ?? "1") === "0") return null;
  // Every step counts as progress, or the 25-minute watchdog counts from the last clip (recording 567, 21 Dec).
  const alive = () => { lastProgress.set(job.recordingId, Date.now()); };
  const report = (b: Record<string, unknown>) => { alive(); return api("POST", `/api/agent/clip-jobs/${job.recordingId}/clean`, b).catch(() => {}); };
  let pct = 0;
  // In hand: told to the site every minute, and handed back by release() if this worker stops part-way.
  cleaning.add(job.recordingId);
  const beat = setInterval(() => { api("POST", `/api/agent/clip-jobs/${job.recordingId}/clean/beat`, { pct: Math.round(pct) }).catch(() => {}); }, 60_000);
  /** An ffmpeg whose own progress keeps the job alive. */
  const watched = (args: string[], moved: (at: { sec: number; frames: number }) => void = () => {}) => slot(() => { alive(); return watchFfmpeg(args, (at) => { alive(); moved(at); }); });
  const graphFlag = process.env.FFMPEG_GRAPH_FLAG || "-filter_complex_script";
  const took = (from: number) => `${Math.round((Date.now() - from) / 1000)}s`;
  try {
    await report({ status: "running", start: true });
    console.log(`[${job.recordingId}] cleaning the episode…`);
    const words = await wordsFor(source, dir);
    if (!words.length) throw new Error("no word timings to clean with");
    const pcmFile = path.join(dir, "clean.pcm");
    await watched(["-i", source, "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", pcmFile]);
    const env = envelope(await fs.readFile(pcmFile));
    await fs.rm(pcmFile, { force: true });
    const duration = env.length * 0.01;
    const cuts = snapToAudio(cutList(words), env);
    const keeps = keepRanges(cuts, duration);
    const removed = cuts.reduce((t, c) => t + (c.end - c.start), 0);
    const count = (why: string) => cuts.filter((c) => c.why === why).length;
    console.log(`[${job.recordingId}]   ${count("filler")} fillers, ${count("noise")} throat clears/coughs, ${count("false-start")} false starts, ${count("silence")} pauses, lead ${cuts.find((c) => c.why === "lead") ? "trimmed" : "kept"}, tail ${cuts.find((c) => c.why === "tail") ? "trimmed" : "kept"} — ${Math.round(removed)}s off`);
    if (keeps.length < 2) {
      await report({ status: "done", fillers: 0, falseStarts: 0, pauses: 0, removedSec: 0, durationSec: duration });
      return null;
    }

    // The sound: one pass makes the MP3, and the track the video gets.
    const hasVideo = /Video:/.test(await run("ffprobe", ["-hide_banner", "-i", source]).catch((e: Error) => e.message));
    const picture = (process.env.CLEAN_VIDEO ?? "1") !== "0" && hasVideo && duration <= 2 * 3600;
    const audioGraph = path.join(dir, "clean-audio.txt");
    await fs.writeFile(audioGraph, soundGraph(keeps, picture));
    const mp3 = path.join(dir, `${job.recordingId}-clean.mp3`);
    const sound = path.join(dir, "clean-sound.m4a");
    let from = Date.now();
    await watched(["-i", source, graphFlag, audioGraph, "-map", "[mp3]", "-c:a", "libmp3lame", "-b:a", "192k", mp3, ...(picture ? ["-map", "[snd]", "-c:a", "aac", "-b:a", "160k", sound] : [])]);
    console.log(`[${job.recordingId}]   clean sound made in ${took(from)}`);
    const audioKey = await uploadBig(mp3, "audio/mpeg");
    await fs.rm(mp3, { force: true });
    console.log(`[${job.recordingId}]   clean audio uploaded`);
    await report({ status: "running", audioKey, fillers: count("filler") + count("noise"), falseStarts: count("false-start"), pauses: count("silence") + count("lead") + count("tail"), removedSec: Math.round(removed), durationSec: Math.round(duration) });

    // Video, 720p — the heavy part, and optional.
    let videoKey: string | undefined;
    if (picture) {
      const mp4 = path.join(dir, `${job.recordingId}-clean.mp4`);
      from = Date.now();
      try {
        // One slot is left for whoever else is waiting: a long episode never holds every ffmpeg.
        const side = Math.max(1, Math.min(4, FFMPEG_SLOTS - 1));
        await cleanPicture({ source, sound, keeps, dir, out: mp4, side, threads: Math.max(1, Math.ceil(cpuLimit() / side)), preset: process.env.CLEAN_PRESET || "superfast", go: watched, pct: (n) => { pct = n; } });
      } catch (err) {
        console.warn(`[${job.recordingId}]   the video in parts didn't work (${(err as Error).message}), making it in one pass`);
        const graph = path.join(dir, "clean-video.txt");
        await fs.writeFile(graph, selectGraph(keeps));
        await watched(["-i", source, graphFlag, graph, "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", process.env.CLEAN_PRESET || "superfast", "-crf", "23", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", mp4], (at) => { pct = Math.min(100, (at.sec / Math.max(1, duration - removed)) * 100); });
      }
      console.log(`[${job.recordingId}]   clean video made in ${took(from)}`);
      alive();
      videoKey = await uploadBig(mp4, "video/mp4");
      if (keepVideo) await fs.copyFile(mp4, keepVideo);
      await fs.rm(mp4, { force: true });
      console.log(`[${job.recordingId}]   clean video uploaded`);
    }
    // The kept stretches, so times in the original (chapters, clips) can be
    // placed exactly in the clean one.
    const made = picture ? keptFrames(keeps) : snapTo(keeps, 300);
    const kept = toStore(made);
    await report({ status: "done", audioKey, videoKey, fillers: count("filler") + count("noise"), falseStarts: count("false-start"), pauses: count("silence") + count("lead") + count("tail"), removedSec: Math.round(removed), durationSec: Math.round(duration), keeps: kept });
    console.log(`[${job.recordingId}] clean episode done`);
    return made;
  } catch (err) {
    console.warn(`[${job.recordingId}] clean episode failed: ${(err as Error).message}`);
    await report({ status: "failed", error: (err as Error).message });
    return null;
  } finally {
    clearInterval(beat);
    cleaning.delete(job.recordingId);
  }
}

/**
 * Tell the site where this job has got to. The podcaster's processing screen
 * reads it, and each report also keeps the claim fresh. Never fatal: a job that
 * can't report still finishes.
 */
/**
 * Render one moment's three shapes with Creatomate (through our API, which
 * holds the key): our framing, our title band, its word-by-word captions. The
 * finished files come back here and go up to our own storage like any render,
 * so nothing depends on Creatomate keeping them. Returns null when Creatomate
 * isn't set up or fails, and the caller renders with ffmpeg instead.
 */
async function renderWithCreatomate(
  job: Job,
  m: Moment,
  source: string,
  geo: Awaited<ReturnType<typeof frameGeometry>>,
  files: { wide: string; vertical: string; square: string },
  shapes: Shape[] = ["vertical", "square", "wide"],
): Promise<Set<Shape>> {
  // The shapes Creatomate made. Whatever it didn't, the caller makes with ffmpeg:
  // a slow wide mustn't throw away a vertical and a square that are already done.
  const made = new Set<Shape>();
  if ((process.env.CLIP_RENDERER || "").toLowerCase() === "ffmpeg") return made;
  try {
    const probe = await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", source]);
    const [srcW, srcH] = probe.trim().split(",").map(Number);
    // Hand Creatomate just this moment, not the episode. Given the whole file
    // (611MB for an hour) it fetched all of it for each of the three shapes,
    // and one clip took seven minutes. Cut here (a few seconds), upload
    // ~20MB, and the moment starts at 0 in it; shot times are already
    // relative to the moment.
    const cut = path.join(path.dirname(files.wide), `source-${Math.round(m.startSec)}.mp4`);
    await run("ffmpeg", ["-y", "-v", "error", "-ss", String(m.startSec), "-i", source, "-t", String(m.endSec - m.startSec), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", cut]);
    const signed = await api<{ uploadUrl: string; readUrl: string }>("POST", "/api/agent/clean-files/upload-url", { name: `clip-source-${job.recordingId}-${Math.round(m.startSec)}.mp4` });
    await run("curl", ["-s", "-f", "--retry", "5", "--retry-all-errors", "--retry-delay", "3", "-X", "PUT", "-T", cut, signed.uploadUrl, "-H", "content-type: video/mp4"]);
    const { renders } = await api<{ renders: { shape: "wide" | "vertical" | "square"; id: string }[] }>("POST", "/api/agent/clip-renders", {
      videoUrl: signed.readUrl || job.downloadUrl,
      start: signed.readUrl ? 0 : m.startSec,
      length: m.endSec - m.startSec,
      shapes,
      title: m.title,
      show: job.show,
      geo: { srcW, srcH, ...geo },
    });
    const pending = new Map(renders.map((r) => [r.id, r.shape]));
    const sent = Date.now();
    const deadline = sent + 15 * 60_000;
    // Once one shape is back, the others get three more minutes: a straggler
    // (it's been the wide) is quicker to make here than to wait out.
    let firstBack = 0;
    while (pending.size && Date.now() < deadline && !(firstBack && Date.now() - firstBack > 3 * 60_000)) {
      await new Promise((z) => setTimeout(z, 5000));
      for (const [id, shape] of Array.from(pending)) {
        const s = await api<{ status: string; url: string; error: string }>("GET", `/api/agent/clip-renders/${id}`);
        if (s.status === "failed") {
          console.warn(`[${job.recordingId}] Creatomate ${shape} failed (${s.error || "no reason"}) — making it here`);
          pending.delete(id);
          continue;
        }
        if (s.status === "succeeded" && s.url) {
          const got = await fetch(s.url);
          if (!got.ok || !got.body) throw new Error(`couldn't fetch the ${shape} render: ${got.status}`);
          // Straight to disk, not through memory.
          await pipeline(Readable.fromWeb(got.body as never), createWriteStream(files[shape]));
          pending.delete(id);
          made.add(shape);
          firstBack ||= Date.now();
          console.log(`[${job.recordingId}] Creatomate ${shape} back in ${Math.round((Date.now() - sent) / 1000)}s`);
        }
      }
    }
    if (pending.size) console.warn(`[${job.recordingId}] Creatomate still on ${Array.from(pending.values()).join(", ")} — making ${pending.size === 1 ? "it" : "them"} here`);
    return made;
  } catch (err) {
    console.warn(`[${job.recordingId}] Creatomate didn't render this one (${(err as Error).message}) — using ffmpeg`);
    return made;
  }
}

/** When each held job last reported progress, for the watchdog in tick(). */
const lastProgress = new Map<number, number>();

function progress(id: number, p: Record<string, unknown>): void {
  lastProgress.set(id, Date.now());
  api("POST", `/api/agent/clip-jobs/${id}/progress`, p).catch(() => {});
}

/**
 * A job that has said nothing for this long is frozen, not slow: on 5 Oct both
 * lanes sat at "clip 2 of 4" for forty minutes while the heartbeat kept them
 * looking alive, and the queue behind them never moved. Whole episodes finish
 * in under ten minutes.
 */
const STALL_MS = 25 * 60_000;

/** A clean-episode-only job: fetch the recording and make the clean episode. */
async function handleClean(job: Job): Promise<void> {
  // The clips are done: a shutdown or a failure here must never requeue or
  // fail them. The clean episode reports its own outcome.
  holding.delete(job.recordingId);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `clean-${job.recordingId}-`));
  try {
    console.log(`[${job.recordingId}] clean episode only — ${job.show}`);
    const source = path.join(dir, "segment.mp4");
    const res = await fetch(job.downloadUrl);
    if (!res.ok || !res.body) throw new Error(`couldn't download the recording: ${res.status}`);
    await pipeline(Readable.fromWeb(res.body as never), createWriteStream(source));
    await cleanEpisode(job, source, dir);
  } catch (err) {
    console.warn(`[${job.recordingId}] clean episode failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/clip-jobs/${job.recordingId}/clean`, { status: "failed", error: (err as Error).message }).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Where to point the camera in each shape. Measured per moment rather than
 * once per file: a layout can change mid-episode — a solo intro becoming a
 * two-shot — and one cropdetect call is cheaper than getting it wrong.
 */
/**
 * The two tiles of a MilitaryVoices Radio show, from the station's own picture (a fixed layout: two framed tiles side by side
 * on navy, a LIVE badge top left and an "up next" card low right). Their places are fractions of the frame, trimmed so neither
 * badge nor card is in them. Null when a tile is empty (one person on air), so the usual framing takes over.
 */
async function radioTiles(source: string, atSec: number) {
  const dims = (await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", source])).trim().split(",").map(Number);
  const [fw, fh] = dims;
  if (!fw || !fh) return null;
  const box = (x0: number, x1: number) => ({ x: even(fw * x0), y: even(fh * 0.2583), w: even(fw * (x1 - x0)), h: even(fh * (0.7222 - 0.2583)) });
  const left = box(0.0125, 0.495), right = box(0.5047, 0.986);
  // A tile with a picture in it is brighter than the navy it sits on (about 10).
  const lit = async (b: { x: number; y: number; w: number; h: number }) => {
    const out = await run("ffmpeg", ["-hide_banner", "-ss", String(atSec + 1), "-t", "2", "-i", source, "-vf", `crop=${b.w}:${b.h}:${b.x}:${b.y},signalstats,metadata=print:key=lavfi.signalstats.YAVG`, "-f", "null", "-"]).catch(() => "");
    const v = [...out.matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]));
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length > 22 : false;
  };
  if (!(await lit(left)) || !(await lit(right))) return null;
  return { whole: { x: 0, y: 0, w: fw, h: fh }, left, right, stack: true };
}

/**
 * How closely to follow the speaker. "shots": per camera cut and every ~8s
 * (Creatomate can reframe mid-clip). "one": a single look from the middle
 * (our own renderer frames one speaker). "none": only a wide shape was asked
 * for, which shows the whole picture — no looks at all.
 */
type FocusMode = "shots" | "one" | "none";

/**
 * Is this frame the MilitaryVoices Radio program page? Its picture sits on navy, with a navy gutter down each side of the tiles
 * (a Zoom or camera picture has black or a face there). Checked before the Radio tile crop is used on a recording nobody flagged,
 * so a layout chosen on a Zoom recording is never cut by the Radio tile boxes.
 */
export async function isRadioPage(source: string, atSec: number): Promise<boolean> {
  try {
    const dims = (await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", source])).trim().split(",").map(Number);
    const [fw, fh] = dims;
    if (!fw || !fh) return false;
    const strip = async (x: number) => {
      const f = path.join(os.tmpdir(), `radio-${process.pid}-${Date.now()}-${Math.round(x)}.png`);
      try {
        await ffmpeg(["-ss", String(atSec + 1), "-i", source, "-frames:v", "1", "-vf", `crop=${even(fw * 0.008)}:${even(fh * 0.4)}:${even(x)}:${even(fh * 0.29)},scale=1:1`, f]);
        const { data } = await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        return { r: data[0], g: data[1], b: data[2] };
      } finally { await fs.rm(f, { force: true }).catch(() => {}); }
    };
    const navy = (c: { r: number; g: number; b: number }) => c.r < 30 && c.g < 45 && c.b > 40 && c.b < 130;
    const [a, b] = await Promise.all([strip(fw * 0.001), strip(fw * 0.99)]);
    return navy(a) && navy(b);
  } catch {
    return false;
  }
}

/**
 * The two tiles of our own studio's picture (a MilitaryVoices studio room: framed tiles on the room's flat colour, each
 * person's name card in its lower corner), in source pixels. Null when it isn't two tiles at this moment (one person, a
 * clip or slides on screen). wholeTiles: each tile is shown whole in its half of a stacked clip, so no name card is cut.
 */
/*
 * Beside each other, or one above the other (23 Dec 2026: that wasn't looked for, and a square clip cut off the top person's
 * head). left is then the top one. steady: a stack that is still the same stack in the middle and at the end of the moment.
 */
export async function studioTiles(source: string, atSec: number, endSec = atSec) {
  try {
    const dims = (await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", source])).trim().split(",").map(Number);
    const [fw, fh] = dims;
    if (!fw || !fh) return null;
    const look = async (t: number) => {
      const f = path.join(os.tmpdir(), `tiles-${process.pid}-${Date.now()}-${Math.round(t * 10)}-${Math.random().toString(36).slice(2, 8)}.png`);
      try {
        await ffmpeg(["-ss", String(t), "-i", source, "-frames:v", "1", "-vf", "scale=480:-2", f]);
        const { data, info } = await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        const rgb = new Uint8Array(data);
        return { rgb, w: info.width, h: info.height, pair: findPair(rgb, info.width, info.height) };
      } finally { await fs.rm(f, { force: true }).catch(() => {}); }
    };
    const one = await look(atSec + 1);
    if (!one.pair) return null;
    const { pair } = one;
    // Found by their outlines alone: only two people when both boxes move, so two cards on a shared screen never count.
    if (pair.edges) {
      const later = await Promise.all([2.5, 4].map((d) => look(atSec + d).catch(() => null)));
      const same = later.filter((x) => x && samePair(pair, x.pair, one.w));
      if (![pair.first, pair.second].every((t) => same.some((x) => movesIn(one.rgb, x!.rgb, one.w, t)))) return null;
    }
    const steady = pair.from === "side" || endSec - atSec < 4
      || (await Promise.all([(atSec + endSec) / 2, endSec - 1.5].map((t) => look(t).then((x) => samePair(pair, x.pair, one.w)).catch(() => false)))).every(Boolean);
    const kx = fw / one.w, ky = fh / one.h;
    const box = (b: { x: number; y: number; w: number; h: number }) => ({ x: even(b.x * kx), y: even(b.y * ky), w: even(b.w * kx), h: even(b.h * ky) });
    const pics: [Box, Box] = [box(pictureIn(one.rgb, one.w, pair.first)), box(pictureIn(one.rgb, one.w, pair.second))];
    return { whole: { x: 0, y: 0, w: fw, h: fh }, left: box(pair.first), right: box(pair.second), stack: true as const, wholeTiles: true, pics, steady };
  } catch {
    return null;
  }
}

/**
 * Where each person's head usually is in their own picture, and everywhere it goes, for the halves and the captions.
 * Several small looks across the clip, never one in the middle: people lean, most of all as they start and finish
 * (Podcasting's check of real clips, 23 Dec 2026). A look that fails is left out.
 */
export async function headsIn(source: string, m: Moment, pics: [Box, Box], dir: string): Promise<[Head | null, Head | null]>;
export async function headsIn(source: string, m: Moment, pics: Box[], dir: string): Promise<(Head | null)[]>;
export async function headsIn(source: string, m: Moment, pics: Box[], dir: string): Promise<(Head | null)[]> {
  const times = lookTimes(m.endSec - m.startSec);
  // Each look's picture is named by its tenth of a second, so two people never share one: their own folders.
  const heads = await Promise.all(pics.map(async (p, i) => {
    const own = path.join(dir, `heads-${i}`);
    await fs.mkdir(own, { recursive: true });
    const looks: (Box | null)[] = [];
    const at: number[] = [];
    // Three at a time each: a dozen at once is how a busy hour turns into refused looks.
    const see = async (ts: number[]) => { for (let k = 0; k < ts.length; k += 3) { const some = ts.slice(k, k + 3); looks.push(...await Promise.all(some.map((t) => speakerFocus(source, m, "", p, own, m.startSec + t, true)))); at.push(...some); } };
    await see(times);
    let head = headOver(looks, at);
    // Somebody who moves a long way: a few more looks to find when, so the picture can follow them.
    for (let more = lookAgain(head, p); more.length && at.length < times.length + 12; more = lookAgain(head, p)) { await see(more.slice(0, times.length + 12 - at.length)); head = headOver(looks, at); }
    return head;
  }));
  return heads;
}

/**
 * Three people on a video call, each in their own picture, in the same places for the whole clip, and all three move (a camera
 * that's off doesn't). Not sure of all of that: null, and the clip is made as it was before we knew about three.
 */
export async function threeTiles(source: string, m: Moment): Promise<{ whole: Box; pics: Box[]; tiles: Box[] } | null> {
  try {
    const src = await sizeOf(source), len = m.endSec - m.startSec;
    if (!src || len < 3) return null;
    const look = async (t: number): Promise<{ rgb: Uint8Array; w: number; h: number; three: Three | null }> => {
      const f = path.join(os.tmpdir(), `three-${process.pid}-${Date.now()}-${Math.round(t * 10)}-${Math.random().toString(36).slice(2, 8)}.png`);
      try {
        await ffmpeg(["-ss", String(t), "-i", source, "-frames:v", "1", "-vf", "scale=480:-2", f]);
        const { data, info } = await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true }), rgb = new Uint8Array(data);
        return { rgb, w: info.width, h: info.height, three: findThree(rgb, info.width, info.height) };
      } finally { await fs.rm(f, { force: true }).catch(() => {}); }
    };
    // One look says no for nearly every clip there is.
    const one = await look(m.startSec + Math.min(1, len * 0.1));
    if (!one.three) return null;
    const later = await Promise.all([0.25, 0.5, 0.75, 1].map((k) => look(k < 1 ? m.startSec + len * k : Math.max(m.startSec + len * 0.85, m.endSec - 1.5))));
    if (!later.every((l) => sameThree(one.three, l.three, l.w)) || !one.three.people.every((t) => later.some((l) => movesIn(one.rgb, l.rgb, one.w, t)))) return null;
    const kx = src.w / one.w, ky = src.h / one.h, box = (b: Box): Box => ({ x: even(b.x * kx), y: even(b.y * ky), w: even(b.w * kx), h: even(b.h * ky) });
    return { whole: { x: 0, y: 0, w: src.w, h: src.h }, pics: one.three.people.map((t) => box(pictureIn(one.rgb, one.w, t))), tiles: one.three.people.map(box) };
  } catch { return null; }
}

/** Two people on screen at this moment: the Radio program page with both tiles lit, our studio's two tiles, or exactly two equal panels side by side. */
async function twoPeopleAt(source: string, atSec: number): Promise<boolean> {
  try {
    if (await isRadioPage(source, atSec)) return !!(await radioTiles(source, atSec).catch(() => null));
    if (await studioTiles(source, atSec)) return true;
    const f = path.join(os.tmpdir(), `two-${process.pid}-${Date.now()}.png`);
    try {
      await ffmpeg(["-ss", String(atSec + 1), "-i", source, "-frames:v", "1", "-vf", "scale=480:-2", f]);
      const { data, info } = await sharp(f).greyscale().raw().toBuffer({ resolveWithObject: true });
      return analyzeFrame(new Uint8Array(data), info.width, info.height).ok;
    } finally { await fs.rm(f, { force: true }).catch(() => {}); }
  } catch {
    return false;
  }
}

/** The podcaster chose who shows of three people, and we aren't sure there are three: the old video stays, and the page says why. */
export class NotThree extends Error { constructor(readonly off = false) { super(off ? "Showing three people is paused right now, so this clip stays as it was." : "We couldn't find all three people in this clip, so it stays as it was."); } }
/** "Both people" was picked and only one was found: the clip stays as it was, and the page says why. */
export class NotTwo extends Error { constructor() { super("We could only find one person in this clip, so it stays as it was."); } }
/** Whether clips may show three people (the site's switch, server/clipFraming.ts). Asked only when three were found. Can't ask: no, and the clip is made as before. */
export const threeSwitch = { on: async (recordingId: number): Promise<boolean> => { try { return (await api<{ on?: boolean }>("GET", `/api/agent/clip-three?recordingId=${recordingId}`)).on === true; } catch (err) { console.warn(`three-person switch not read: ${(err as Error).message.slice(0, 160)}`); return false; } } };

export async function framingFor(job: Job, source: string, m: Moment, within: Line[], dir: string, mode: FocusMode = "shots") {
  type Shots = { from: number; to: number; focus: Box | null }[] | null;
  /** Both people in the clip: the vertical has them one over the other, the square side by side (squareHalves). */
  const both = async <T extends { left: Box | null; right: Box | null }>(g: T, pics: [Box, Box]) =>
    ({ ...g, two: { pics, heads: mode === "none" ? [null, null] : await headsIn(source, m, pics, dir) } as Two, focus: null as Box | null, focusShots: null as Shots });
  let layout = job.options?.layout ?? "auto";
  // Three people on a call (Andrew, 24 Dec 2026): everyone, unless the podcaster picked two of them, just the speaker, or the whole
  // picture. Looked for before two, which would cut a gallery of three into a top half and a bottom half.
  const pick = job.clipEdit?.framing, three = layout === "side" || layout === "radio" ? null : await threeTiles(source, m);
  if (pick?.asked && !three) throw new NotThree();
  const call = three && (await threeSwitch.on(job.recordingId)) ? three : null;
  // Off, and this clip shows three or two of three: made the old way it would be worse than it is, so it's left alone.
  if (three && !call && pick?.who && layout !== "single") throw new NotThree(true);
  if (call) {
    const own = layout === "auto" && !pick?.who ? job.layoutDefault : undefined;
    if (layout !== "single" && own !== "single") {
      const who = pick?.who?.length === 2 && pick.who.every((k) => k >= 0 && k < 3) ? pick.who : [0, 1, 2];
      console.log(`[${job.recordingId}]   three people on screen: ${who.length === 3 ? "everyone" : `two of them (${who.map((k) => k + 1).join(" and ")})`}`);
      const found = mode === "none" ? who.map(() => null) : await headsIn(source, m, who.map((k) => call.pics[k]), dir);
      const all: All = { pics: call.pics, heads: call.pics.map((_, k) => found[who.indexOf(k)] ?? null), who }, none = { focus: null as Box | null, focusShots: null as Shots, cuts: false };
      if (who.length === 3) return { whole: call.whole, left: null, right: null, stack: false, keepWhole: true, all, two: null as Two | null, ...none };
      const [a, b] = who;
      return { whole: call.whole, left: call.tiles[a], right: call.tiles[b], stack: true, wholeTiles: true, all, two: { pics: [call.pics[a], call.pics[b]], heads: [found[0] ?? null, found[1] ?? null] } as Two, ...none };
    }
    layout = "single";
  }
  // "Both people" picked for a clip: both when there really are two. With one, as Automatic: "stacked" would cut them down the middle.
  // Picked just now, and only one is found: see NotTwo below. A pick from before that is Automatic, as it was.
  const bothPicked = layout === "both" && pick?.bothAsked === true;
  if (layout === "both") layout = (await twoPeopleAt(source, m.startSec)) ? "stacked" : "auto";
  // The podcaster's account-wide default, for a recording with no layout of its own and nothing chosen on screen: used only when two people
  // are really on screen, so a solo episode is never cut in half by a default meant for two.
  // Nothing chosen and two people really on screen (Radio tiles, or two equal panels: a Zoom gallery of two filling 16:9 too):
  // vertical and square clips stack them (PM for Andrew, 23 Nov 2026). Their saved default still wins; a saved "side" is
  // Stacked now. Can't tell: Automatic as before, so a solo show is never cut in half. Wide clips use the whole picture
  // whatever this says, and the full episode never comes through here.
  if (layout === "auto" && (await twoPeopleAt(source, m.startSec))) {
    const def = job.layoutDefault === "side" ? "stacked" : job.layoutDefault;
    layout = def && def !== "auto" ? def : "stacked";
    console.log(`[${job.recordingId}]   two people on screen: ${def && def !== "auto" ? `the podcaster's default (${layout})` : "stacked"}`);
  }
  // Chosen by the person: the whole picture, both people in it, over a blurred copy of itself. No stack, no following.
  if (layout === "side") {
    // A Radio show: the two tiles together as one wide picture (not the whole program page with its badges and cards).
    if (await isRadioPage(source, m.startSec)) {
      const t = await radioTiles(source, m.startSec).catch(() => null);
      if (t) {
        const whole = { x: t.left.x, y: t.left.y, w: t.right.x + t.right.w - t.left.x, h: t.left.h };
        console.log(`[${job.recordingId}]   Radio show: the two tiles side by side`);
        return { whole, left: null, right: null, stack: false, keepWhole: true, focus: null, focusShots: null } as unknown as Awaited<ReturnType<typeof frameGeometry>> & { keepWhole: boolean; focus: Box | null; focusShots: { from: number; to: number; focus: Box | null }[] | null };
      }
    }
    const g = await frameGeometry(source, m.startSec);
    return { whole: g.whole, left: null, right: null, stack: false, keepWhole: true, focus: null, focusShots: null } as unknown as Awaited<ReturnType<typeof frameGeometry>> & { keepWhole: boolean; focus: Box | null; focusShots: { from: number; to: number; focus: Box | null }[] | null };
  }
  // A MilitaryVoices Radio show, two people: one over the other, each in their own tile.
  if (layout === "radio") {
    const t = await radioTiles(source, m.startSec).catch(() => null);
    if (t) { console.log(`[${job.recordingId}]   Radio show: the two tiles stacked`); return both(t, [t.left, t.right]); }
  }
  // Stacked chosen on a Radio recording that was never flagged: still the two tiles, not a split of the whole program page.
  if (layout === "stacked" && (await isRadioPage(source, m.startSec))) {
    const t = await radioTiles(source, m.startSec).catch(() => null);
    if (t) { console.log(`[${job.recordingId}]   Radio show: the two tiles stacked`); return both(t, [t.left, t.right]); }
  }
  // Stacked on our own studio's picture: each person's whole tile, name card and all (Riccoh's 474 lost half of Scott's card).
  // "Just the speaker" on it keeps to that person's own tile, so half of the other one never shows.
  let solo: Box[] | null = call?.pics ?? null;
  if (!call && (layout === "stacked" || layout === "single")) {
    const st = await studioTiles(source, m.startSec, m.endSec);
    if (st && layout === "stacked" && st.steady) { console.log(`[${job.recordingId}]   studio: the two tiles, whole`); return both(st, st.pics); }
    // The scene changes during the clip, so places found at its start are wrong later: the whole picture, everyone in it.
    if (st && layout === "stacked") {
      console.log(`[${job.recordingId}]   studio: the scene changes in this clip, so the whole picture`);
      return { whole: st.whole, left: null, right: null, stack: false, keepWhole: true, cuts: true, two: null as Two | null, focus: null as Box | null, focusShots: null as Shots };
    }
    if (st?.steady) solo = st.pics;
  }
  let measured = await frameGeometry(source, m.startSec);
  // Chosen by the person: two panels stacked even when the picture isn't wider than 2 to 1 (a Zoom gallery of two), or never.
  if (layout === "stacked" && measured.whole && !measured.stack) {
    const w = measured.whole, mid = Math.floor(w.w / 2);
    measured = { whole: w, left: { x: w.x, y: w.y, w: mid, h: w.h }, right: { x: w.x + mid, y: w.y, w: w.w - mid, h: w.h }, stack: true };
  }
  if (layout === "single" && measured.stack) measured = { whole: measured.whole, left: null, right: null, stack: false } as typeof measured;
  if (measured.stack && measured.left && measured.right) return both(measured, [measured.left, measured.right]);
  // Looked for in every way we have, and there aren't two: the clip stays as it was and the page says why (Andrew's yes, 24 Dec 2026).
  if (bothPicked) throw new NotTwo();
  let focus: Box | null = null;
  let focusShots: { from: number; to: number; focus: Box | null }[] | null = null;
  /** Between cameras. Not the same as framing in turns: one person who moves is framed again too. */
  let cuts: boolean | undefined;
  if (mode === "one" && !measured.stack && process.env.ANTHROPIC_API_KEY) {
    focus = await speakerFocus(source, m, within.map((l) => l.text).join(" "), measured.whole, dir);
    return { ...measured, solo, focus, focusShots };
  }
  if (mode === "shots" && !measured.stack && process.env.ANTHROPIC_API_KEY) {
    // One camera, or a produced show cutting between cameras: find who's
    // speaking in each shot.
    // Cuts, and inside a long shot a look every eight seconds — a camera
    // that zooms or pans moves the speaker without any cut to find.
    const cameras = await shotsIn(source, m);
    cuts = cameras.length > 1;
    const shots = cameras.flatMap((sh) => {
      const n = Math.max(1, Math.round((sh.to - sh.from) / 8));
      const step = (sh.to - sh.from) / n;
      return Array.from({ length: n }, (_, i) => ({ from: sh.from + i * step, to: i === n - 1 ? sh.to : sh.from + (i + 1) * step }));
    }).slice(0, 12);
    const said = (from: number, to: number) =>
      within.filter((l) => l.endSec > m.startSec + from && l.startSec < m.startSec + to).map((l) => l.text).join(" ") || within.map((l) => l.text).join(" ");
    // Asked together, four at a time, not one after another: a dozen looks in series was minutes a clip.
    focusShots = new Array(shots.length);
    let nextShot = 0;
    await Promise.all(Array.from({ length: Math.min(4, shots.length) }, async () => {
      for (let k = nextShot++; k < shots.length; k = nextShot++) {
        const sh = shots[k];
        focusShots![k] = { ...sh, focus: await speakerFocus(source, m, said(sh.from, sh.to), measured.whole, dir, m.startSec + (sh.from + sh.to) / 2) };
      }
    }));
    // Neighbours that frame the same person in the same place are one
    // shot: no reframe where nothing moved.
    const same = (a: Box | null, b: Box | null) =>
      !!a && !!b && Math.abs(a.x + a.w / 2 - (b.x + b.w / 2)) < measured.whole!.w * 0.08 && Math.abs(a.y + a.h / 2 - (b.y + b.h / 2)) < measured.whole!.h * 0.1 && Math.abs(a.w - b.w) < a.w * 0.35;
    focusShots = focusShots.reduce<typeof focusShots>((acc, sh) => {
      const last = acc[acc.length - 1];
      if (last && same(last.focus, sh.focus)) last.to = sh.to;
      else acc.push({ ...sh });
      return acc;
    }, []);
    if (focusShots.length === 1) { focus = focusShots[0].focus; focusShots = null; }
    console.log(`[${job.recordingId}]   speaker focus: ${shots.length} shot(s), ${[focus, ...(focusShots ?? []).map((x) => x.focus)].filter(Boolean).length} framed`);
  }
  // ffmpeg frames a single speaker; only Creatomate follows a camera that cuts.
  return { ...measured, solo, focus, focusShots, cuts };
}

/** A file's picture size, or null. */
async function sizeOf(file: string): Promise<{ w: number; h: number } | null> {
  const [w, h] = (await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]).catch(() => "")).trim().split(",").map(Number);
  return w > 0 && h > 0 ? { w, h } : null;
}

/** What we saw and how we framed it, in the page's terms (shared/clipFraming.ts): where "Adjust" starts from. Ours, even when theirs was drawn. */
export function framingSeen(geo: unknown, src: { w: number; h: number }) {
  const two = twoOf(geo), all = allOf(geo), g = geo as { whole?: Box | null; solo?: Box[] | null; keepWhole?: boolean; cuts?: boolean };
  // Framed in turns: where they are the longest is where Adjust starts.
  const focus = focusOf(geo) ?? (shotsOf(geo) ?? []).filter((s) => s.focus).sort((a, b) => b.to - b.from - (a.to - a.from))[0]?.focus ?? null, pics = all?.pics ?? two?.pics ?? g.solo ?? null, auto: { vertical?: FrameSet; square?: FrameSet } = {}, every: { vertical?: FrameSet; square?: FrameSet } = {};
  for (const [shape, H] of [["vertical", 1920], ["square", 1080]] as const) {
    const halves = two && halvesFor(two.pics, 1080, H, 220, two.heads);
    // Three people: everyone's place goes along whoever shows, so the page can start from it if they switch.
    const parts = pics?.length === 3 ? threeFor(pics, 1080, H, 220, all?.heads ?? [null, null, null]) : null;
    if (parts) every[shape] = parts.map((x) => [asFrame(x.crop, src)]);
    if (parts && all?.who.length === 3) auto[shape] = every[shape];
    else if (halves) auto[shape] = halves.map((x) => [asFrame(x.crop, src)]);
    else if (!two && focus && g.whole && !g.keepWhole) auto[shape] = [[asFrame(frameAround(focus, roomFor(geo, focus, g.whole), 1080 / (H - 220)), src)]];
  }
  const people = pics?.map((p) => ({ x: Math.max(0, p.x / src.w), y: Math.max(0, p.y / src.h), w: Math.min(1, p.w / src.w), h: Math.min(1, p.h / src.h) })) ?? null;
  return { seen: { width: src.w, height: src.h, people, cuts: !!g.cuts }, auto, ...(all?.who.length === 2 ? { pair: all.who } : {}), ...(pics?.length === 3 ? { all: every } : {}) };
}

/**
 * One person at a time, and the camera changes: each camera framed once (agent/cameraCut.ts). Only where the site has it on; anything
 * uncertain or that goes wrong, and geo is left as it was, so the clip is made the way it is today. Gives back what to tell the site.
 */
export async function cameras(geo: unknown, source: string, m: Moment, dir: string, which: { clipId: number } | { recordingId: number }, offset: number, said: string): Promise<{ cameras: unknown[]; closer: boolean } | null> {
  const g = geo as { whole?: Box | null; solo?: Box[] | null; stack?: boolean; keepWhole?: boolean; cuts?: boolean; cams?: Cam[] };
  if (g.cuts !== true || !g.whole || g.stack || g.keepWhole || g.solo || twoOf(geo) || allOf(geo)) return null;
  try {
    const first = "recordingId" in which, site = await api<Known>("GET", `/api/agent/clip-cameras?${first ? `recordingId=${which.recordingId}` : `clipId=${which.clipId}`}`), src = site.on === true ? await sizeOf(source) : null;
    if (!src) return null;
    const whole = g.whole, len = m.endSec - m.startSec, closer = first || site.closer === true, own = path.join(dir, `cameras-${Math.round(m.startSec * 10)}`), one = focusOf(geo);
    const look = async (t: number, head: boolean) => { const d = path.join(own, `${head ? "h" : "s"}${Math.round(t * 100)}`); await fs.mkdir(d, { recursive: true }); return speakerFocus(source, m, said, whole, d, m.startSec + t, head); };
    await fs.mkdir(own, { recursive: true });
    const t0 = Date.now(), got = await camerasIn({
      run, source, from: m.startSec, len, whole, src, dir: own, framed: shotsOf(geo) ?? (one ? [{ from: 0, to: len, focus: one }] : []), speaker: (t) => look(t, false), headAt: (t) => look(t, true),
      usual: (f, aspect) => { const crop = f ? frameAround(f, whole, aspect) : wholeHeight(whole, aspect); return { crop, room: !!f && !!headroomFor(crop, f, whole) }; },
      aspects: { vertical: 1080 / 1700, square: 1080 / 860 }, site, offset, closer,
    });
    if (got.draw) g.cams = got.draw;
    console.log(`  cameras: ${got.save?.length ? `${got.save.length} found` : got.why ?? "none"}${got.draw ? ", each framed once" : ", made as before"} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    return got.save ? { cameras: got.save, closer } : null;
  } catch (err) { console.warn(`cameras not looked for; made as before: ${(err as Error).message.slice(0, 200)}`); return null; }
}
/** After the clip is in, like the rest of what we tell the site. */
async function tellCameras(which: { clipId: number } | { recordingId: number; startSec: number; endSec: number }, found: Awaited<ReturnType<typeof cameras>>): Promise<void> {
  if (found) await api("POST", "/api/agent/clip-cameras", { ...which, ...found }).catch((err) => console.warn(`cameras not kept: ${(err as Error).message.slice(0, 160)}`));
}

/** Sent after the clip is safely in: a problem here never costs them the clip. */
async function tellFraming(which: { clipId: number } | { recordingId: number; startSec: number; endSec: number }, geo: unknown, source: string, m: Moment, own: Kit["own"] = {}): Promise<void> {
  const g = geo as { cuts?: boolean };
  // Two people are framed only where neither tile moves. Anyone else, when nobody looked for cuts: look now.
  const cuts = g.cuts ?? (twoOf(geo) || allOf(geo) ? false : (await shotsIn(source, m)).length > 1), src = await sizeOf(source);
  if (!src) return;
  const said = framingSeen({ ...(geo as object), cuts }, src);
  // A shape drawn with a fix we remembered: that's how it's framed.
  for (const s of ["vertical", "square"] as const) { const f = own[s] && framingSeen(own[s].geo, src); if (f?.auto[s]) said.auto[s] = f.auto[s]; if (f?.all?.[s] && said.all) said.all[s] = f.all[s]; }
  await api("POST", "/api/agent/clip-framing", { ...which, ...said }).catch((err) => console.warn(`framing not reported: ${(err as Error).message.slice(0, 160)}`));
}

/**
 * "Edit text": the same moment, the same framing, a new title and subtitle.
 * Only the moment is fetched (ffmpeg reads just that range of the file), and
 * it goes through Creatomate only — if that fails the clip stays as it was
 * rather than coming back plainer. Never throws: a failed edit must not
 * touch the recording's own status.
 */
/**
 * Who draws animated captions. Our own renderer since 27 Sep 2026: the same
 * look as Creatomate, in about a minute a clip rather than eight (and a wide
 * that Creatomate often never returned). CLIP_RENDERER=creatomate goes back.
 */
function usesCreatomate(): boolean {
  return (process.env.CLIP_RENDERER || "local").toLowerCase() === "creatomate";
}

/**
 * "Two people on screen?" (19 Nov 2026). Looks at six frames spread through a recording; when at least four of them show
 * exactly two equal panels side by side, writes a suggestion on the recording with a still of each layout, from the real
 * footage. It never renders clips and never changes a layout: the Make clips screen shows it as a question and the person
 * decides. Unsure means no suggestion.
 */
async function handleLayoutProbe(job: Job): Promise<void> {
  const tag = `[${job.recordingId}] layout`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `layout-${job.recordingId}-`));
  try {
    const dur = Math.max(30, job.durationSec || 0);
    const stamps = [0.12, 0.25, 0.4, 0.55, 0.7, 0.85].map((f) => Math.round(Math.max(5, Math.min(dur - 5, f * dur))));
    type Seen = { t: number; a: Extract<FrameAnalysis, { ok: true }>; data: Uint8Array; width: number };
    const seen: Seen[] = [];
    for (const t of stamps) {
      const file = path.join(dir, `f${t}.png`);
      try { await ffmpeg(["-ss", String(t), "-i", job.downloadUrl, "-frames:v", "1", "-vf", "scale=480:-2", file]); } catch { continue; }
      const { data, info } = await sharp(file).greyscale().raw().toBuffer({ resolveWithObject: true });
      let a = analyzeFrame(new Uint8Array(data), info.width, info.height);
      // Our own studio's two tiles on the room's colour: the same two people, seen as tiles (Riccoh's 474, 24 Nov).
      if (!a.ok) {
        const c = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        const st = findTiles(new Uint8Array(c.data), c.info.width, c.info.height);
        if (st.ok && !st.edges) a = { ok: true, left: st.left.x, right: st.right.x + st.right.w - 1, top: Math.min(st.left.y, st.right.y), bottom: Math.max(st.left.y + st.left.h, st.right.y + st.right.h) - 1, divider: Math.round((st.left.x + st.left.w + st.right.x) / 2) };
      }
      if (a.ok) seen.push({ t, a, data: new Uint8Array(data), width: info.width });
    }
    const confidence = seen.length / stamps.length;
    console.log(`${tag}: ${seen.length} of ${stamps.length} frames show two panels`);
    if (seen.length < 4) {
      await api("POST", `/api/agent/layout-suggest/${job.recordingId}/done`, { suggested: "", people: 1, confidence });
      return;
    }
    // Stills from the middle-most frame that passed, larger than the check frame.
    const pick = seen[Math.floor(seen.length / 2)];
    const big = path.join(dir, "big.png");
    await ffmpeg(["-ss", String(pick.t), "-i", job.downloadUrl, "-frames:v", "1", "-vf", "scale=960:-2", big]);
    const k = 960 / pick.width;
    const L = Math.round(pick.a.left * k), R = Math.round(pick.a.right * k), T = Math.round(pick.a.top * k), B = Math.round(pick.a.bottom * k), D = Math.round(pick.a.divider * k);
    const even2 = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
    const ph = even2(B - T), pw = even2(Math.min(D - L - 8, R - D - 8)), cw = even2(R - L);
    const out = (name: string) => path.join(dir, `layout-${job.recordingId}-${name}.jpg`);
    const still = (name: string, graph: string) => ffmpeg(["-i", big, "-filter_complex", graph, "-frames:v", "1", "-q:v", "3", out(name)]);
    const previews: Record<string, string> = {};
    // Stacked: each person's own panel, one over the other. Studio tiles (no dark divider) show whole, as the clips will.
    const asTiles = !analyzeFrame(pick.data, pick.width, Math.round(pick.data.length / pick.width)).ok;
    const half = (x: number, n: string) => asTiles
      ? `[${n}]crop=${pw}:${ph}:${x}:${T},split=2[${n}1][${n}2];[${n}1]scale=480:426:force_original_aspect_ratio=increase,crop=480:426,boxblur=8:2[${n}bg];[${n}2]scale=480:426:force_original_aspect_ratio=decrease[${n}fg];[${n}bg][${n}fg]overlay=(W-w)/2:(H-h)/2[${n}o]`
      : `[${n}]crop=${pw}:${ph}:${x}:${T},scale=480:426:force_original_aspect_ratio=increase,crop=480:426[${n}o]`;
    await still("stacked", `[0:v]split=2[a][b];${half(L, "a")};${half(asTiles ? D + 2 : D + 8, "b")};[ao][bo]vstack=2`);
    // Side by side: the whole picture over a blurred copy of itself.
    await still("side", `[0:v]crop=${cw}:${ph}:${L}:${T},split=2[a][b];[a]scale=480:852:force_original_aspect_ratio=increase,crop=480:852,scale=60:106,boxblur=2:1,scale=480:852[bg];[b]scale=480:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2`);
    // Follow the speaker, as an example: the panel with the most movement, cropped to the vertical frame.
    let leftMove = 0, rightMove = 0;
    try {
      const f2 = path.join(dir, "f2.png");
      await ffmpeg(["-ss", String(pick.t + 1.5), "-i", job.downloadUrl, "-frames:v", "1", "-vf", "scale=480:-2", f2]);
      const { data: d2, info: i2 } = await sharp(f2).greyscale().raw().toBuffer({ resolveWithObject: true });
      if (i2.width === pick.width && d2.length === pick.data.length) {
        for (let y = pick.a.top; y <= pick.a.bottom; y += 2) for (let x = pick.a.left; x <= pick.a.right; x += 2) {
          const dv = Math.abs(d2[y * i2.width + x] - pick.data[y * i2.width + x]);
          if (x < pick.a.divider) leftMove += dv; else rightMove += dv;
        }
      }
    } catch { /* the example is the left panel */ }
    const sx = rightMove > leftMove ? D + 8 : L;
    await still("single", `[0:v]crop=${pw}:${ph}:${sx}:${T},crop='min(iw,ih*480/852)':ih:(iw-ow)/2:0,scale=480:852`).catch(() => undefined);
    for (const name of ["stacked", "side", "single"]) {
      try { await fs.access(out(name)); previews[name] = await uploadFile(out(name), "image/jpeg"); } catch { /* optional */ }
    }
    await api("POST", `/api/agent/layout-suggest/${job.recordingId}/done`, {
      suggested: "stacked", people: 2, confidence, reason: "Two people side by side", previews,
    });
    console.log(`${tag}: suggested stacked (${Math.round(confidence * 100)}%)`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/layout-suggest/${job.recordingId}/failed`, {}).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * One or two people in a wide clip: where their heads are, so the captions keep off them (Andrew's yes, 24 Dec 2026; wideClear). Two whose
 * heads we've found for the other shapes cost nothing. Otherwise three small looks at each, or one in each shot, about a cent or two. Not
 * sure where a head is, or everyone in a picture kept whole: nothing, and the captions stay in their usual place.
 */
export async function nearHeads(geo: unknown, source: string, m: Moment, dir: string, looked: boolean): Promise<Head[]> {
  const g = geo as { whole?: Box | null; solo?: Box[] | null; keepWhole?: boolean; cuts?: boolean }, two = twoOf(geo), len = m.endSec - m.startSec;
  if (!g.whole || g.keepWhole) return [];
  if (two && looked) return two.heads.filter((b): b is Head => !!b);
  const pics = two?.pics ?? (g.solo?.length === 2 ? g.solo : [g.whole]), shots = pics.length === 1 ? shotsOf(geo) : null;
  const times = shots && shots.length > 1 ? shots.slice(0, 6).map((s) => (s.from + s.to) / 2) : [0.2, 0.5, 0.8].map((k) => k * len);
  const seen = await Promise.all(pics.map(async (p, i) => { const own = path.join(dir, `near-${i}`); await fs.mkdir(own, { recursive: true }); return Promise.all(times.map((t) => speakerFocus(source, m, "", p, own, m.startSec + t, true))); }));
  return seen.flatMap((looks) => {
    const got = looks.filter((b): b is Box => !!b);
    if (got.length < 2) return [];
    // A head in each shot of its own; in one steady picture, where it usually is.
    if (shots && shots.length > 1) return got;
    const head = headOver(looks);
    return head ? [head] : [];
  });
}
/**
 * A wide clip of a call with three people shows all three, whoever the podcaster picked for the other shapes, so its captions need to
 * know where everybody's head is. Looks only for the ones we haven't looked for. One or two people: nearHeads.
 */
async function wideHeads(geo: unknown, source: string, m: Moment, dir: string, looked: boolean): Promise<void> {
  const all = allOf(geo), solo = (geo as { solo?: Box[] | null } | undefined)?.solo, pics = all?.pics ?? (solo?.length === 3 ? solo : null);
  if (!pics) { try { const near = await nearHeads(geo, source, m, dir, looked); if (near.length) (geo as { near?: Head[] }).near = near; } catch (err) { console.warn(`heads not looked for; wide captions in their usual place: ${(err as Error).message.slice(0, 160)}`); } return; }
  const heads = pics.map((_, k) => all?.heads[k] ?? null), more = pics.flatMap((_, k) => (looked && all?.who.includes(k) ? [] : [k]));
  try {
    if (more.length) { const own = path.join(dir, "wide-heads"); await fs.mkdir(own, { recursive: true }); (await headsIn(source, m, more.map((k) => pics[k]), own)).forEach((b, i) => { heads[more[i]] = b; }); }
    (geo as { low?: (Head | null)[] }).low = heads;
  } catch (err) { console.warn(`three heads not looked for; captions in their usual place: ${(err as Error).message.slice(0, 160)}`); }
}

/**
 * The words of a clip that's made again, with every name its podcaster corrected: the ones we know a wrong spelling of, one word or
 * more, then the ones heard in yet another way, from the saved words (server/clipWords.ts). Can't ask: only the first.
 */
export async function wordsAgain(heard: TimedWord[], clipId: number, fix?: { to: string; from: string[] } | null, fixes?: { to: string; from: string[] }[] | null): Promise<TimedWord[]> {
  const all = [...(fix ? [fix] : []), ...(fixes ?? [])], words = swapAcross(fixAllIn(fixNameIn(heard, fix), fixes), all);
  if (!all.length || !words.length) return words;
  try {
    const { said, names } = await api<{ said?: string; names?: string[] }>("GET", `/api/agent/clip-words?clipId=${clipId}`);
    return typeof said === "string" && Array.isArray(names) ? keepNames(words, said, names) : words;
  } catch (err) { console.warn(`[clip ${clipId}] saved names not read: ${(err as Error).message.slice(0, 160)}`); return words; }
}

/** What the check needs to look at a finished clip and draw a shape of it again (agent/clipCheck.ts): this moment, these words. */
function kitFor(source: string, m: Moment, shapes: Shape[], files: Record<Shape, string>, dir: string, geo: unknown, style: CaptionStyle | null | undefined, again: (shape: Shape, file: string, geo: Geo, style: CaptionStyle | null | undefined, dir: string) => Promise<void>): Kit {
  const fresh = async (tag: string) => fs.mkdtemp(path.join(dir, `${tag}-`));
  return {
    shapes, files, len: m.endSec - m.startSec, dir, geo: geo as Geo, style, upload: (f) => uploadFile(f, "video/mp4"),
    keep: async (shape, g) => { const full = await sizeOf(source); if (!full) return null; const f = framingSeen(g, full); return { src: full, ...(shape !== "wide" && f.auto[shape] ? { auto: f.auto[shape] } : {}), ...(f.pair ? { pair: f.pair } : {}) }; },
    draw: async (shape, file, g, s) => again(shape, file, g, s, await fresh("again")),
    headAt: async (pic, t) => speakerFocus(source, m, "", pic, await fresh("look"), m.startSec + t, true),
    sourceAt: async (t) => {
      const f = path.join(await fresh("bars"), "f.png"), full = await sizeOf(source);
      if (!full) return null;
      await ffmpeg(["-ss", String(m.startSec + t), "-i", source, "-frames:v", "1", "-vf", "scale=480:-2", f]);
      const { data, info } = await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      return { rgb: new Uint8Array(data), w: info.width, h: info.height, full };
    },
  };
}

/** tryOut: the check's own: the clip is made here to see how it does, and nothing is sent back but what was found. */
async function handleEdit(job: Job, tryOut?: Started): Promise<void> {
  const e = job.clipEdit!;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `edit-${e.clipId}-`));
  const tag = `[clip ${e.clipId}]`;
  try {
    console.log(`${tag} new text — "${e.title}" / "${e.subtitle}"`);
    const len = e.endSec - e.startSec;
    const cut = path.join(dir, "moment.mp4");
    await run("ffmpeg", ["-y", "-v", "error", "-ss", String(e.startSec), "-i", job.downloadUrl, "-t", String(len), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", cut]);
    const m: Moment = { title: e.title, caption: "", reason: "", startSec: 0, endSec: len };
    const shapes: Shape[] = e.shapes?.length ? e.shapes : ["vertical", "square", "wide"];
    const tall = shapes.includes("vertical") || shapes.includes("square");
    const geo = await framingFor(job, cut, m, [], dir, tall ? "shots" : "none");
    if (shapes.includes("wide") && e.style?.pos == null) await wideHeads(geo, cut, m, dir, tall);
    const seen = tall ? await cameras(geo, cut, m, dir, { clipId: e.clipId }, e.startSec, "") : null;
    const src = await sizeOf(cut);
    if (e.framing && src) (geo as { set?: unknown }).set = { framing: e.framing, src };
    // Their framing, and we can't draw it: the old video stays, rather than one framed our way.
    else if (e.framing) throw new Error("couldn't measure the picture for their framing");
    const files = { wide: path.join(dir, "wide.mp4"), vertical: path.join(dir, "vertical.mp4"), square: path.join(dir, "square.mp4") };
    let kit: Kit | null = null, heard: Saved | null = null;
    // What the finished-clip check put right on this clip stays right.
    const own = await keptFor(api, e.clipId, shapes, geo as Geo, e.style, src), geoFor = (x: Shape) => (own[x]?.geo ?? geo) as typeof geo, styleFor = (x: Shape) => (own[x] ? own[x].style : e.style);
    if (Object.keys(own).length) console.log(`${tag} drawn with the fix we remembered: ${Object.keys(own).join(", ")}`);
    // A caption size or place of its own is drawn here (Creatomate's layout is fixed).
    if (usesCreatomate() && !e.style && !e.framing && !Object.keys(own).length) {
      if ((await renderWithCreatomate({ ...job, show: e.subtitle }, m, cut, geo, files, shapes)).size < shapes.length) throw new Error("Creatomate couldn't make it just now");
    } else {
      const band = path.join(dir, "band.png");
      await fs.writeFile(band, await titleBand(e.title, 1080, 220, e.subtitle.toUpperCase()));
      const said = await sameWords(e.clipId, e.startSec, e.endSec, () => momentWords(cut, m, [], dir)), words = await wordsAgain(said.words, e.clipId, e.fix, job.fixes);
      heard = said.keep;
      await Promise.all(shapes.map((x) => render(cut, files[x], m, x, x === "wide" ? undefined : { file: band, height: 220 }, geoFor(x), [], path.join(dir, "caps"), words, styleFor(x))));
      kit = kitFor(cut, m, shapes, files, dir, geo, e.style, (x, f, g, s, own) => render(cut, f, m, x, x === "wide" ? undefined : { file: band, height: 220 }, g as typeof geo, [], own, words, s));
      kit.own = own;
    }
    if (tryOut) { if (kit) await checkClip(api, run, { clipId: e.clipId }, kit, { started: tryOut }); return; }
    await api("POST", `/api/agent/clip-edits/${e.clipId}/done`, {
      url: shapes.includes("wide") ? await uploadFile(files.wide, "video/mp4") : "",
      verticalUrl: shapes.includes("vertical") ? await uploadFile(files.vertical, "video/mp4") : "",
      squareUrl: shapes.includes("square") ? await uploadFile(files.square, "video/mp4") : "",
    });
    console.log(`${tag} updated`);
    if (tall) await tellFraming({ clipId: e.clipId }, geo, cut, m, own);
    await tellCameras({ clipId: e.clipId }, seen);
    await keepHeard({ clipId: e.clipId }, heard);
    void askForThumb(api, { clipId: e.clipId });
    // Their own change: we may look, and never touch it.
    if (kit) await checkClip(api, run, { clipId: e.clipId }, kit, { edited: true, until: Date.now() + 60_000 });
  } catch (err) {
    if (tryOut) { console.warn(`${tag} not tried out: ${(err as Error).message}`); await api("POST", `/api/agent/clip-checks/${e.clipId}/failed`, { claim: tryOut.claim, error: (err as Error).message.slice(0, 200) }).catch(() => {}); return; }
    console.warn(`${tag} edit failed: ${(err as Error).message}`);
    if (err instanceof NotTwo) await api("POST", "/api/agent/clip-framing", { clipId: e.clipId, notTwo: true }).catch((x) => console.warn(`${tag} not said: ${(x as Error).message.slice(0, 160)}`));
    if (err instanceof NotThree) await api("POST", "/api/agent/clip-framing", { clipId: e.clipId, notThree: true, off: err.off }).catch((x) => console.warn(`${tag} not said: ${(x as Error).message.slice(0, 160)}`));
    await api("POST", `/api/agent/clip-edits/${e.clipId}/failed`, { error: (err as Error).message }).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * "Edit episode": intro + the episode (trimmed) + outro, one 720p file, filed
 * in the Library as a new recording. Each part is scaled into 1280×720 (never
 * cropped), set to 30fps and stereo 48k so they join cleanly; a part with no
 * sound gets silence of its own length. Never throws.
 */
const SUGGEST_TOOL = {
  name: "suggest_edits",
  description: "Recommend how to edit this episode: where the show really starts and ends, and any sections to cut from the middle.",
  input_schema: {
    type: "object" as const,
    properties: {
      start: { type: ["number", "null"], description: "Seconds: where the show really begins (after tech checks, countdowns, \"are we recording?\"). null if it already starts cleanly." },
      startReason: { type: "string" },
      end: { type: ["number", "null"], description: "Seconds: where the show really ends (after the sign-off, before goodbyes off-mic and fumbling to stop the recording). null if it already ends cleanly." },
      endReason: { type: "string" },
      cuts: {
        type: "array",
        description: "Sections to remove from the middle, in order. Only real problems. Empty if there are none.",
        items: {
          type: "object",
          properties: {
            from: { type: "number", description: "Seconds, on the first word to cut." },
            to: { type: "number", description: "Seconds, just before the first word to keep." },
            reason: { type: "string", description: "One short sentence, the way an editor would say it to the host." },
          },
          required: ["from", "to", "reason"],
        },
      },
    },
    required: ["start", "end", "cuts"],
  },
};

/**
 * "Suggest edits": transcribe this version of the episode, then have Claude
 * read it like an editor would. The host decides; nothing is cut here.
 */
async function handleSuggest(job: Job): Promise<void> {
  const tag = `[${job.recordingId}] suggest`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `suggest-${job.recordingId}-`));
  try {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error("The AI isn't set up on the worker.");
    // A transcript kept from the first run covers the original: no download, no transcribing.
    let lines = job.transcript ?? [];
    let dur = job.durationSec;
    if (!transcriptCovers(lines, job.durationSec)) {
      const file = path.join(dir, "episode.mp4");
      const res = await fetch(job.downloadUrl);
      if (!res.ok || !res.body) throw new Error(`Couldn't fetch the episode (${res.status}).`);
      await pipeline(Readable.fromWeb(res.body as never), createWriteStream(file));
      lines = await transcribeWithScribe(file, dir).catch(async (err) => {
        console.warn(`${tag}: Scribe failed: ${err.message} — falling back`);
        if (process.env.DEEPGRAM_API_KEY) return transcribeWithDeepgram(file, dir);
        return transcribeLocally(file, dir);
      });
      dur = Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).catch(() => "0")).trim()) || job.durationSec;
    } else {
      console.log(`${tag}: using the kept transcript (${lines.length} lines)`);
    }
    if (!lines.length) {
      await api("POST", `/api/agent/suggest-edits/${job.recordingId}/done`, { items: [] });
      return;
    }
    const client = new Anthropic({ apiKey: key, timeout: 5 * 60_000, maxRetries: 1 });
    const prompt = `You are the editor for a military and veteran podcast${job.show ? `, "${job.show}"` : ""}${job.host ? `, hosted by ${job.host}` : ""}. The host has asked what should come out of this episode before it's published.

Length: ${Math.round(dur)} seconds. Below is the transcript, each line prefixed with its offset in seconds.

Recommend:
- start: where the show really begins. Cut the tech check, the countdown, "can you hear me", "are we live", small talk before the welcome. If it opens cleanly, null.
- end: where the show really ends: just after the last sign-off line. Cut goodbyes after that, "stop the recording", fumbling. If it ends cleanly, null.
- cuts: sections from the middle that a careful editor would remove: a restart or retake ("let me say that again"), a tech problem (frozen audio, "you cut out"), a phone or a dog interrupting, off-the-record talk someone asked to leave out, housekeeping between host and guest. Not ums or short pauses: those are already handled. Not anything that is simply slow or off-topic but still a real part of the conversation: the host's voice and their guest's stories stay.

Be conservative: every cut must be something the host would thank you for. Put cut edges on word boundaries: from = the start of the first word to remove, to = the start of the first word to keep. Fewer, certain suggestions beat many doubtful ones. None at all is a fine answer.

Transcript:
${transcriptText(lines)}`;
    const out = await client.messages.create({
      model: "claude-opus-5",
      max_tokens: 16000,
      thinking: { type: "adaptive" },
      tools: [SUGGEST_TOOL],
      tool_choice: { type: "tool", name: "suggest_edits" },
      messages: [{ role: "user", content: prompt }],
    });
    const use = out.content.find((c) => c.type === "tool_use");
    const r = (use && use.type === "tool_use" ? use.input : {}) as { start?: number | null; startReason?: string; end?: number | null; endReason?: string; cuts?: unknown };
    let cuts = r.cuts as { from: number; to: number; reason: string }[] | string | undefined;
    if (typeof cuts === "string") { try { cuts = JSON.parse(cuts); } catch { cuts = []; } }
    const items: { kind: "start" | "end" | "cut"; from: number; to: number; reason: string }[] = [];
    if (typeof r.start === "number" && r.start > 0.5 && r.start < dur / 2) items.push({ kind: "start", from: 0, to: r.start, reason: r.startReason || "Before the show begins." });
    if (typeof r.end === "number" && r.end > dur / 2 && dur - r.end > 0.5) items.push({ kind: "end", from: r.end, to: dur, reason: r.endReason || "After the show ends." });
    for (const c of Array.isArray(cuts) ? cuts : []) {
      const from = Number(c.from), to = Number(c.to);
      if (Number.isFinite(from) && Number.isFinite(to) && to - from >= 0.5 && from >= 0 && to <= dur) items.push({ kind: "cut", from, to, reason: String(c.reason ?? "") });
    }
    console.log(`${tag}: ${items.length} suggestion${items.length === 1 ? "" : "s"}`);
    await api("POST", `/api/agent/suggest-edits/${job.recordingId}/done`, { items });
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/suggest-edits/${job.recordingId}/failed`, { error: (err as Error).message }).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Focus on the speaker, for a whole episode (Andrew via PM, 24 Nov 2026)
// ---------------------------------------------------------------------------
// Two people side by side in our studio: during a long stretch where one of
// them talks (20 s or more), the picture moves in to that person's tile, and
// back out to both for the back-and-forth. Hard cuts, the way a director
// would. One person: a slow drift toward their face, a fifth closer, never a
// jump. Everything here can give up: then the episode is made as it was.

type FocusPlan =
  | { kind: "two"; fw: number; fh: number; tiles: { left: Box; right: Box }; wins: { from: number; to: number; side: "left" | "right" }[] }
  | { kind: "one"; fw: number; fh: number; pts: { at: number; x: number; y: number }[] };

const FOCUS_MIN_RUN = 20;

/** Talking turns: one speaker's lines run together, a short "mm-hmm" from the other doesn't break the turn. */
export function speakerRuns(lines: Line[]): { speaker: string; from: number; to: number }[] {
  const ls = lines.filter((l) => l.speaker && l.endSec > l.startSec).sort((a, b) => a.startSec - b.startSec);
  const runs: { speaker: string; from: number; to: number }[] = [];
  for (const l of ls) {
    const cur = runs[runs.length - 1];
    const short = l.endSec - l.startSec < 2.5 && l.text.split(/\s+/).length <= 6;
    if (cur && cur.speaker === l.speaker && l.startSec - cur.to < 2.5) cur.to = Math.max(cur.to, l.endSec);
    else if (cur && cur.speaker !== l.speaker && short && l.startSec - cur.to < 2.5) continue; // an interjection: stay on the speaker
    else runs.push({ speaker: l.speaker, from: l.startSec, to: l.endSec });
  }
  return runs;
}

/**
 * The stretches to move in on: each long turn, from 3 s in (the listener hears who's talking first) until it ends.
 * A long turn goes back to both for 6 s every minute (never leaving a stub under 20 s), so the other person is seen listening.
 */
export function focusWindows(runs: { speaker: string; from: number; to: number }[], sideOf: Record<string, "left" | "right">) {
  const out: { from: number; to: number; side: "left" | "right" }[] = [];
  for (const r of runs) {
    if (!sideOf[r.speaker] || r.to - r.from < FOCUS_MIN_RUN) continue;
    const side = sideOf[r.speaker], end = r.to + 0.2;
    let at = r.from + 3;
    while (end - at > 80) { out.push({ from: at, to: at + 54, side }); at += 60; }
    out.push({ from: at, to: end, side });
  }
  return out;
}

export async function episodeFocusPlan(job: Job, source: string, dir: string, tag: string, from: number, to: number): Promise<FocusPlan | null> {
  try {
    const dims = (await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", source])).trim().split(",").map(Number);
    const [fw, fh] = dims;
    if (!fw || !fh || fw / fh < 1.5) { console.log(`${tag}: focus skipped (not a wide picture)`); return null; }
    let lines: Line[] = (job.transcript ?? []).filter((l) => l.endSec > from && l.startSec < to);
    if (!lines.length) lines = (await transcribeWithDeepgram(source, dir).catch(() => [] as Line[])).filter((l) => l.endSec > from && l.startSec < to);
    const whole: Box = { x: 0, y: 0, w: fw, h: fh };
    const len = to - from;
    // Two tiles at two of three looks: our studio's picture.
    const looks = await Promise.all([0.25, 0.5, 0.75].map((f) => studioTiles(source, from + len * f)));
    const tiles = looks.find(Boolean) ?? null;
    if (tiles && looks.filter(Boolean).length >= 2) {
      const talk = new Map<string, number>();
      for (const l of lines) if (l.speaker) talk.set(l.speaker, (talk.get(l.speaker) ?? 0) + (l.endSec - l.startSec));
      const top = [...talk.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k);
      if (top.length < 2) { console.log(`${tag}: focus skipped (two tiles, but one voice in the transcript)`); return null; }
      const mid = (tiles.left.x + tiles.left.w + tiles.right.x) / 2;
      const sideOf: Record<string, "left" | "right"> = {};
      for (const spk of top) {
        const picks = lines.filter((l) => l.speaker === spk && l.endSec - l.startSec >= 3).sort((a, b) => (b.endSec - b.startSec) - (a.endSec - a.startSec)).slice(0, 3);
        const votes = { left: 0, right: 0 };
        for (const l of picks) {
          const at = (l.startSec + l.endSec) / 2;
          const b = await speakerFocus(source, { title: "", caption: "", reason: "", startSec: l.startSec, endSec: l.endSec }, l.text, whole, dir, at);
          if (b) votes[b.x + b.w / 2 < mid ? "left" : "right"]++;
        }
        if (votes.left !== votes.right && Math.max(votes.left, votes.right) >= 2) sideOf[spk] = votes.left > votes.right ? "left" : "right";
      }
      if (!sideOf[top[0]] || !sideOf[top[1]] || sideOf[top[0]] === sideOf[top[1]]) { console.log(`${tag}: focus skipped (couldn't tell who sits where)`); return null; }
      const wins = focusWindows(speakerRuns(lines), sideOf).map((w) => ({ ...w, from: Math.max(from, w.from), to: Math.min(to, w.to) })).filter((w) => w.to - w.from >= 10);
      console.log(`${tag}: focus: ${wins.length} long turn${wins.length === 1 ? "" : "s"} (${Math.round(wins.reduce((n, w) => n + w.to - w.from, 0))}s on one speaker)`);
      return wins.length ? { kind: "two", fw, fh, tiles: { left: tiles.left, right: tiles.right }, wins } : null;
    }
    // One person: look every so often and drift toward them. Two or more voices in one picture (not our tiles) stay as they are,
    // so nobody is pushed to the edge.
    const share = new Map<string, number>();
    for (const l of lines) if (l.speaker) share.set(l.speaker, (share.get(l.speaker) ?? 0) + (l.endSec - l.startSec));
    const total = [...share.values()].reduce((n, v) => n + v, 0);
    if (total && [...share.values()].filter((v) => v / total >= 0.15).length > 1) { console.log(`${tag}: focus skipped (more than one voice, one picture)`); return null; }
    const step = Math.min(90, Math.max(20, len / 30));
    const ats: number[] = [];
    for (let t = from + Math.min(5, len / 4); t < to - 2; t += step) ats.push(t);
    const said = (t: number) => lines.filter((l) => l.endSec > t - 8 && l.startSec < t + 8).map((l) => l.text).join(" ");
    const found: ({ at: number; x: number; y: number } | null)[] = new Array(ats.length).fill(null);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(4, ats.length) }, async () => {
      for (let k = next++; k < ats.length; k = next++) {
        const at = ats[k];
        const b = await speakerFocus(source, { title: "", caption: "", reason: "", startSec: at - 4, endSec: at + 4 }, said(at) || "(one person talking to camera)", whole, dir, at);
        found[k] = b ? { at, x: b.x + b.w / 2, y: b.y + b.h * 0.45 } : null;
      }
    }));
    const pts = found.filter((p): p is { at: number; x: number; y: number } => !!p);
    if (pts.length < Math.max(2, ats.length * 0.6)) { console.log(`${tag}: focus skipped (found the person in ${pts.length} of ${ats.length} looks)`); return null; }
    console.log(`${tag}: gentle reframe from ${pts.length} looks`);
    return { kind: "one", fw, fh, pts };
  } catch (err) {
    console.warn(`${tag}: focus skipped: ${(err as Error).message}`);
    return null;
  }
}

/** The filters that take the joined episode [inL] (1280x720) to [outL] with the focus on. `toOut` maps source seconds into it. */
export function focusFilters(plan: FocusPlan, toOut: (t: number) => number, inL: string, outL: string): string[] {
  const OW = 1280, OH = 720;
  const s = Math.min(OW / plan.fw, OH / plan.fh), ox = (OW - plan.fw * s) / 2, oy = (OH - plan.fh * s) / 2;
  const ev = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  if (plan.kind === "two") {
    // Each tile as a 16:9 region of the joined picture, a little room around it.
    const region = (b: Box) => {
      const bx = ox + b.x * s, by = oy + b.y * s, bw = b.w * s, bh = b.h * s;
      let w = bw / bh > 16 / 9 ? bw : bh * 16 / 9; let h = w * 9 / 16;
      w *= 1.04; h *= 1.04;
      if (w > OW) { w = OW; h = w * 9 / 16; }
      if (h > OH) { h = OH; w = h * 16 / 9; }
      const x = Math.min(OW - w, Math.max(0, bx + bw / 2 - w / 2)), y = Math.min(OH - h, Math.max(0, by + bh / 2 - h / 2));
      return { w: ev(w), h: ev(h), x: ev(x), y: ev(y) };
    };
    const out: string[] = [];
    const sides = (["left", "right"] as const).filter((sd) => plan.wins.some((w) => w.side === sd));
    const when = (sd: "left" | "right") => plan.wins.filter((w) => w.side === sd).map((w) => [toOut(w.from), toOut(w.to)]).filter(([a, b]) => b - a >= 5).map(([a, b]) => `between(t,${a.toFixed(2)},${b.toFixed(2)})`).join("+") || "0";
    out.push(`[${inL}]split=${sides.length + 1}[fw0]${sides.map((sd) => `[f${sd}0]`).join("")}`);
    let base = "fw0";
    sides.forEach((sd, k) => {
      const r = region(plan.tiles[sd]);
      out.push(`[f${sd}0]crop=${r.w}:${r.h}:${r.x}:${r.y},scale=${OW}:${OH},setsar=1[f${sd}1]`);
      const o = k === sides.length - 1 ? outL : `fw${k + 1}`;
      out.push(`[${base}][f${sd}1]overlay=0:0:enable='${when(sd)}'${o === outL ? ",format=yuv420p" : ""}[${o}]`);
      base = o;
    });
    return out;
  }
  // One person: a fifth closer, the centre easing from look to look.
  const z = 1.2, cw = ev(OW / z), ch = ev(OH / z);
  const pts = plan.pts.map((p) => ({ t: toOut(p.at), x: Math.min(OW - cw, Math.max(0, ox + p.x * s - cw / 2)), y: Math.min(OH - ch, Math.max(0, oy + p.y * s - ch / 2)) }))
    .filter((p, i, a) => i === 0 || p.t - a[i - 1].t >= 1);
  const track = (k: "x" | "y") => {
    let e = pts[pts.length - 1][k].toFixed(1);
    for (let i = pts.length - 2; i >= 0; i--) {
      const a = pts[i], b = pts[i + 1];
      e = `if(lt(t,${b.t.toFixed(2)}),${a[k].toFixed(1)}+(${(b[k] - a[k]).toFixed(1)})*(t-${a.t.toFixed(2)})/${(b.t - a.t).toFixed(2)},${e})`;
    }
    return `if(lt(t,${pts[0].t.toFixed(2)}),${pts[0][k].toFixed(1)},${e})`;
  };
  return [`[${inL}]crop=${cw}:${ch}:'${track("x")}':'${track("y")}',scale=${OW}:${OH},setsar=1,format=yuv420p[${outL}]`];
}

async function handleEpisodeEdit(job: Job): Promise<void> {
  const e = job.episodeEdit!;
  const tag = `[${job.recordingId}] edit`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `epedit-${job.recordingId}-`));
  try {
    console.log(`${tag}: trim ${e.trimStart}–${e.trimEnd || "end"}${e.introUrl ? `, intro (${e.introTransition ?? "fade"})` : ""}${e.outroUrl ? `, outro (${e.outroTransition ?? "fade"})` : ""}`);
    const probe = async (u: string) => {
      const out = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", u]);
      const j = JSON.parse(out) as { format?: { duration?: string }; streams?: { codec_type: string }[] };
      return { dur: Number(j.format?.duration) || 0, audio: (j.streams ?? []).some((x) => x.codec_type === "audio") };
    };
    // A guest card (a picture) as intro or outro becomes a few seconds of video: faded in and out, with the show's music under it.
    const isCard = (u?: string) => !!u && /\.png(\?|$)/i.test(u);
    const cardClips = new Map<string, string>();
    const cardClip = async (u: string): Promise<string> => {
      const have = cardClips.get(u); if (have) return have;
      const sec = Math.min(12, Math.max(4, e.cardSec || 8));
      const png = path.join(dir, `card-${cardClips.size}.png`);
      const r = await fetch(u); if (!r.ok) throw new Error("couldn't open the guest card");
      await fs.writeFile(png, Buffer.from(await r.arrayBuffer()));
      const clip = path.join(dir, `card-${cardClips.size}.mp4`);
      const sound = e.cardMusicUrl ? ["-stream_loop", "-1", "-i", e.cardMusicUrl] : ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"];
      await run("ffmpeg", ["-y", "-loglevel", "error", "-loop", "1", "-framerate", "30", "-i", png, ...sound, "-t", String(sec),
        "-vf", `scale=1280:720,format=yuv420p,fade=t=in:st=0:d=0.7,fade=t=out:st=${sec - 0.7}:d=0.7`,
        "-af", `aresample=48000,afade=t=in:st=0:d=0.7,afade=t=out:st=${sec - 1.4}:d=1.4`,
        "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-r", "30", "-c:a", "aac", "-b:a", "160k", "-shortest", clip]);
      cardClips.set(u, clip);
      return clip;
    };
    // The show's voiced intro (27 Nov 2026): a line about this guest and topic, read over the show's music, on the card.
    let introText = "";
    // Each end on its own (18 Dec 2026): the editor can keep the voiced intro and put its own video at the end, or the reverse.
    const v = e.voiced;
    const voiceIntro = !!v && v.intro !== false && isCard(e.introUrl);
    const voiceOutro = !!v && v.outro !== false && !!v.outroAudioUrl && isCard(e.outroUrl);
    const cardPngs = new Map<string, string>();
    const cardPng = async (u: string): Promise<string> => {
      const had = cardPngs.get(u); if (had) return had;
      const png = path.join(dir, `voiced-card-${cardPngs.size}.png`);
      const r = await fetch(u); if (!r.ok) throw new Error("couldn't open the guest card");
      await fs.writeFile(png, Buffer.from(await r.arrayBuffer()));
      cardPngs.set(u, png);
      return png;
    };
    let introClip = "", outroClip = "";
    if (v && voiceIntro) {
      let lines: Line[] = job.transcript ?? [];
      if (!v.introText && lines.length < 10) lines = await transcribeWithDeepgram(job.downloadUrl, dir);
      introText = await writeIntroLine(v, lines);
      console.log(`${tag}: voiced intro: "${introText}"`);
      const png = await cardPng(e.introUrl!);
      const voice = path.join(dir, "intro-voice.mp3");
      await speak(v, spoken(v, introText), voice, async (body) => {
        const r = await fetch(`${API_BASE}/api/agent/voiced-tts`, { method: "POST", headers: { "content-type": "application/json", "x-agent-token": AGENT_TOKEN }, body: JSON.stringify(body) });
        if (!r.ok) throw new Error(`the voice didn't come back (${r.status}: ${(await r.text()).slice(0, 160)})`);
        return Buffer.from(await r.arrayBuffer());
      });
      const sound = path.join(dir, "intro-sound.wav");
      await mixIntro(v, voice, sound, dir);
      introClip = path.join(dir, "voiced-intro.mp4");
      await cardVideo(png, sound, introClip, "in");
    }
    if (v && voiceOutro) {
      const o = await fetch(v.outroAudioUrl!); if (!o.ok) throw new Error("couldn't open the outro audio");
      const outroAudio = path.join(dir, "outro-sound" + (path.extname(new URL(v.outroAudioUrl!).pathname) || ".m4a"));
      await fs.writeFile(outroAudio, Buffer.from(await o.arrayBuffer()));
      outroClip = path.join(dir, "voiced-outro.mp4");
      await cardVideo(await cardPng(e.outroUrl!), outroAudio, outroClip, "out");
    }
    if (introClip) e.introUrl = introClip;
    if (outroClip) e.outroUrl = outroClip;
    // The two pieces on their own too, so the editor can play them; never fails the edit.
    const pieces: Record<string, string | number> = {};
    for (const [name, file] of [["intro", introClip], ["outro", outroClip]] as const) {
      if (!file) continue;
      try { pieces[`${name}ClipKey`] = await uploadBig(file, "video/mp4"); pieces[`${name}Sec`] = await durationOf(file); }
      catch (err) { console.warn(`${tag}: ${name} piece not saved: ${(err as Error).message}`); }
    }
    if (isCard(e.introUrl)) e.introUrl = await cardClip(e.introUrl!);
    if (isCard(e.outroUrl)) e.outroUrl = await cardClip(e.outroUrl!);
    const parts: { url: string; ss?: number; t?: number }[] = [];
    if (e.introUrl) parts.push({ url: e.introUrl });
    // The episode as the pieces that are kept: the trim, less any sections cut from the middle.
    const cuts = (e.cuts ?? []).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
    if (!cuts.length) {
      parts.push({ url: job.downloadUrl, ss: e.trimStart || undefined, t: e.trimEnd ? e.trimEnd - e.trimStart : undefined });
    } else {
      const to = e.trimEnd || (await probe(job.downloadUrl)).dur;
      let at = e.trimStart || 0;
      for (const [a, b] of cuts) {
        if (a - at >= 0.2) parts.push({ url: job.downloadUrl, ss: at || undefined, t: a - at });
        at = Math.max(at, b);
      }
      if (to - at >= 0.2) parts.push({ url: job.downloadUrl, ss: at || undefined, t: to - at });
      console.log(`${tag}: ${cuts.length} cut${cuts.length === 1 ? "" : "s"} from the middle, ${parts.length - (e.introUrl ? 1 : 0)} pieces kept`);
    }
    if (e.outroUrl) parts.push({ url: e.outroUrl });
    // The kept pieces, as [from, to] in the episode's own seconds: where each music range lands after the cuts.
    const epEnd = e.trimEnd || (await probe(job.downloadUrl)).dur;
    const kept = parts.filter((p) => p.url === job.downloadUrl).map((p) => [p.ss ?? 0, p.t !== undefined ? (p.ss ?? 0) + p.t : epEnd] as [number, number]);
    const toOut = (t: number) => { let acc = 0; for (const [a, b] of kept) { if (t <= a) return acc; if (t < b) return acc + (t - a); acc += b - a; } return acc; };

    const args: string[] = ["-y", "-v", "error"];
    const graph: string[] = [];
    let silentAt = parts.length;
    const durs: number[] = [];
    for (const [i, p] of parts.entries()) {
      const info = await probe(p.url);
      const dur = p.t ?? Math.max(0, info.dur - (p.ss ?? 0));
      durs.push(dur);
      if (p.ss) args.push("-ss", String(p.ss));
      if (p.t) args.push("-t", String(p.t));
      args.push("-i", p.url);
      graph.push(`[${i}:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,format=yuv420p,settb=AVTB[v${i}]`);
      if (info.audio) {
        graph.push(`[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`);
      } else {
        // Silence as long as this part, so the join stays in step.
        graph.push(`[${silentAt}:a]atrim=duration=${dur.toFixed(3)},aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`);
        (p as { silent?: number }).silent = silentAt++;
      }
    }
    for (const p of parts) if ((p as { silent?: number }).silent !== undefined) args.push("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo");
    // The episode's kept pieces join straight; the intro and outro join it
    // with their transition (a crossfade, or a dip through black) unless it's a cut.
    const first = e.introUrl ? 1 : 0;
    const lastEp = parts.length - (e.outroUrl ? 1 : 0);
    const ep = parts.slice(first, lastEp).map((_, k) => first + k);
    graph.push(`${ep.map((i) => `[v${i}][a${i}]`).join("")}concat=n=${ep.length}:v=1:a=1[mv][ma]`);
    let cur = "m";
    let total = ep.reduce((n, i) => n + durs[i], 0);
    const join = (a: string, b: string, aDur: number, bDur: number, how: "fade" | "black" | "cut" | undefined, out: string) => {
      const T = how === "cut" ? 0 : Math.min(0.75, aDur / 2, bDur / 2);
      if (T < 0.1) {
        graph.push(`[${a}v][${a}a][${b}v][${b}a]concat=n=2:v=1:a=1[${out}v][${out}a]`);
        return aDur + bDur;
      }
      graph.push(`[${a}v][${b}v]xfade=transition=${how === "black" ? "fadeblack" : "fade"}:duration=${T.toFixed(3)}:offset=${(aDur - T).toFixed(3)}[${out}v]`);
      graph.push(`[${a}a][${b}a]acrossfade=d=${T.toFixed(3)}[${out}a]`);
      return aDur + bDur - T;
    };
    // Labels as <name>v / <name>a, so each join can take any two.
    const lbl = (i: number) => { graph.push(`[v${i}]null[p${i}v]`, `[a${i}]anull[p${i}a]`); return `p${i}`; };
    const plan = e.focus ? await episodeFocusPlan(job, job.downloadUrl, dir, tag, e.trimStart || 0, epEnd) : null;
    if (plan) graph.push(...focusFilters(plan, toOut, "mv", "mainv"), `[ma]anull[maina]`);
    else graph.push(`[mv]null[mainv]`, `[ma]anull[maina]`);
    cur = "main";
    if (e.introUrl) { total = join(lbl(0), cur, durs[0], total, e.introTransition, "j1"); cur = "j1"; }
    const bodyLen = ep.reduce((n, i) => n + durs[i], 0);
    // Where the episode itself starts in the finished video: after the intro, less the crossfade.
    const bodyAt = e.introUrl ? total - bodyLen : 0;
    if (e.outroUrl) { const o = parts.length - 1; total = join(cur, lbl(o), total, durs[o], e.outroTransition, "j2"); cur = "j2"; }
    // Music under parts of the episode: each track looped to its stretch, faded in and out,
    // quiet under the voices (or fuller for a stretch with no talking), laid in at its place.
    const music = (e.music ?? []).map((m) => ({ ...m, start: bodyAt + toOut(m.from), end: bodyAt + toOut(m.to) })).filter((m) => m.end - m.start >= 1);
    if (music.length) {
      let at = silentAt;
      const labels: string[] = [];
      for (const [k, m] of music.entries()) {
        args.push("-stream_loop", "-1", "-i", m.url);
        const len = m.end - m.start;
        const fade = Math.min(2, len / 3);
        graph.push(`[${at}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:${len.toFixed(3)},asetpts=PTS-STARTPTS,volume=${m.level === "full" ? "0.6" : "0.12"},afade=t=in:d=${fade.toFixed(2)},afade=t=out:st=${(len - fade).toFixed(3)}:d=${fade.toFixed(2)},adelay=${Math.round(m.start * 1000)}:all=1[mu${k}]`);
        labels.push(`[mu${k}]`);
        at++;
      }
      graph.push(`[${cur}a]${labels.join("")}amix=inputs=${labels.length + 1}:duration=first:normalize=0[am]`, `[${cur}v]format=yuv420p[v]`);
      console.log(`${tag}: music under ${music.length} part${music.length === 1 ? "" : "s"}`);
    } else {
      // The crossfades can hand back 4:4:4 video, which Safari won't play at all and other browsers
      // stutter on: always finish in the ordinary 4:2:0.
      graph.push(`[${cur}v]format=yuv420p[v]`, `[${cur}a]anull[am]`);
    }
    const gain = typeof e.gain === "number" && e.gain >= 0.2 && e.gain <= 1.5 && e.gain !== 1 ? e.gain : 0;
    graph.push(`[am]${gain ? `volume=${gain}` : "anull"}[a]`);
    if (gain) console.log(`${tag}: volume ×${gain}`);
    const script = path.join(dir, "graph.txt");
    await fs.writeFile(script, graph.join(";"));
    const out = path.join(dir, `${job.recordingId}-edited.mp4`);
    await run("ffmpeg", [...args, "-filter_complex_script", script, "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", process.env.CLEAN_PRESET || "superfast", "-crf", "23", "-pix_fmt", "yuv420p", "-profile:v", "high", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", out]);
    const videoKey = await uploadBig(out, "video/mp4");
    await api("POST", `/api/agent/episode-edits/${job.recordingId}/done`, { videoKey, durationSec: Math.round(total), ...(introText ? { introText } : {}), ...pieces });
    console.log(`${tag}: done`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/episode-edits/${job.recordingId}/failed`, { error: (err as Error).message }).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * An import (a Zoom cloud recording): download it (Zoom redirects to its own
 * storage; the auth header only goes to zoom.us), measure it, put it in our
 * storage, and file it. Never throws — a failed import marks that recording.
 */
async function handleImport(job: Job): Promise<void> {
  const tag = `[${job.recordingId}] import`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `import-${job.recordingId}-`));
  try {
    console.log(`${tag}: ${job.title}`);
    const file = path.join(dir, "recording.mp4");
    const res = await fetch(job.downloadUrl, { headers: job.importFrom?.headers ?? {}, redirect: "follow" });
    if (!res.ok || !res.body) throw new Error(`the download was refused (${res.status})`);
    await pipeline(Readable.fromWeb(res.body as never), createWriteStream(file));
    const sizeBytes = (await fs.stat(file)).size;
    // A link can point at anything; only a real video goes in the Library.
    const streams = await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_type", "-of", "csv=p=0", file]).catch(() => "");
    if (!/video/.test(streams)) throw new Error("that address isn't a video file (a Zoom link may need its download token)");
    const durationSec = Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).catch(() => "0")).trim()) || job.durationSec;
    const key = await uploadBig(file, "video/mp4");
    await api("POST", `/api/agent/imports/${job.recordingId}/done`, { key, durationSec: Math.round(durationSec), sizeBytes });
    console.log(`${tag}: in the Library (${Math.round(sizeBytes / 1048576)}MB)`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/imports/${job.recordingId}/failed`, { error: (err as Error).message }).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Music under a finished clip. Over talking it ducks out of the way (a
 * sidechain on the voice); a clip with nothing said gets it at full level.
 * The track loops if the clip runs longer, and fades out at the end.
 */
async function mixMusic(file: string, music: string, speech: boolean): Promise<void> {
  const probe = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", file]);
  const j = JSON.parse(probe) as { format?: { duration?: string }; streams?: { codec_type: string }[] };
  const dur = Number(j.format?.duration) || 0;
  const hasAudio = (j.streams ?? []).some((x) => x.codec_type === "audio");
  const fade = Math.max(0, dur - 1.5).toFixed(2);
  const out = file.replace(/\.mp4$/, "-music.mp4");
  const graph = speech && hasAudio
    ? `[1:a]volume=0.5,afade=t=out:st=${fade}:d=1.5[m];[0:a]asplit=2[v1][v2];[m][v1]sidechaincompress=threshold=0.015:ratio=10:attack=15:release=450[duck];[v2][duck]amix=inputs=2:duration=first:normalize=0[a]`
    : hasAudio
      ? `[1:a]volume=0.9,afade=t=out:st=${fade}:d=1.5[m];[0:a][m]amix=inputs=2:duration=first:normalize=0[a]`
      : `[1:a]volume=0.9,afade=t=out:st=${fade}:d=1.5,atrim=0:${dur.toFixed(2)}[a]`;
  await run("ffmpeg", ["-y", "-v", "error", "-i", file, "-stream_loop", "-1", "-i", music, "-filter_complex", graph, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", dur.toFixed(2), "-movflags", "+faststart", out]);
  await fs.rename(out, file);
}

/**
 * Is anyone talking? The loudness of the voice band across the file: speech
 * sits well above -45 dB; a silent screen share or room tone sits far below.
 */
async function hasSpeech(file: string): Promise<boolean> {
  const out = await run("ffmpeg", ["-v", "info", "-i", file, "-map", "0:a:0?", "-af", "highpass=f=200,lowpass=f=3500,volumedetect", "-f", "null", "-"]).catch((e: Error) => e.message);
  const mean = Number(String(out).match(/mean_volume:\s*(-?[\d.]+) dB/)?.[1]);
  return Number.isFinite(mean) && mean > -45;
}

/**
 * Nothing said in it (a product demo over music, a silent screen share):
 * clips by the clock instead of by the words. One clip if it's a minute or
 * less; otherwise evenly spaced 30-second pieces.
 */
function silentMoments(job: Job): Moment[] {
  const dur = Math.max(1, Math.floor(job.durationSec));
  const title = (job.title || job.show || "Clip").slice(0, 60);
  if (dur <= 60) return [{ title, caption: "", reason: "the whole recording", startSec: 0, endSec: dur }];
  const n = Math.max(1, Math.min(job.clipCount ?? Number(process.env.CLIP_COUNT || 4), Math.floor(dur / 30)));
  const gap = (dur - n * 30) / n;
  return Array.from({ length: n }, (_, i) => {
    const start = Math.floor(gap / 2 + i * (30 + gap));
    return { title: n > 1 ? `${title} · part ${i + 1}` : title, caption: "", reason: "a slice of the recording", startSec: start, endSec: Math.min(dur, start + 30) };
  });
}

/** "Add music": each finished clip, every shape, with the track mixed in; the new files replace them. */
async function handleMusic(job: Job): Promise<void> {
  const mm = job.musicMix!;
  const tag = `[${job.recordingId}] music`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `music-${job.recordingId}-`));
  try {
    console.log(`${tag}: ${mm.name} under ${mm.clips.length} clips`);
    const music = path.join(dir, "music.mp3");
    const got = await fetch(mm.url);
    if (!got.ok) throw new Error(`couldn't fetch the music: ${got.status}`);
    await fs.writeFile(music, new Uint8Array(await got.arrayBuffer()));
    const out: { id: number; url: string; verticalUrl: string; squareUrl: string }[] = [];
    for (const c of mm.clips) {
      const next = { id: c.id, url: "", verticalUrl: "", squareUrl: "" };
      for (const k of ["url", "verticalUrl", "squareUrl"] as const) {
        if (!c[k]) continue;
        const file = path.join(dir, `${c.id}-${k}.mp4`);
        const res = await fetch(c[k]);
        if (!res.ok || !res.body) throw new Error(`couldn't fetch clip ${c.id}: ${res.status}`);
        await pipeline(Readable.fromWeb(res.body as never), createWriteStream(file));
        await mixMusic(file, music, !mm.silent);
        next[k] = await uploadFile(file, "video/mp4");
      }
      out.push(next);
    }
    await api("POST", `/api/agent/music-jobs/${job.recordingId}/done`, { clips: out });
    console.log(`${tag}: done`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/music-jobs/${job.recordingId}/failed`, { error: (err as Error).message }).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * A podcast episode with its show's intro and outro on: intro, then the episode, then outro, joined into one
 * 128k stereo MP3 at podcast loudness. The original audio is never touched; this is a second file the feed plays.
 * Never throws.
 */
async function handleEpisodeBookends(job: Job): Promise<void> {
  const b = job.episodeBookends!;
  const id = b.episodeId;
  const tag = `[episode ${id}] intro and outro`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `epbook-${id}-`));
  try {
    console.log(`${tag}: ${job.title}`);
    const parts: string[] = [];
    const get = async (url: string, name: string) => {
      const file = path.join(dir, name);
      await run("curl", ["-s", "-f", "-L", "--retry", "3", "--max-time", "1800", "-o", file, url]);
      if ((await fs.stat(file)).size < 1024) throw new Error(`${name} came back empty`);
      parts.push(file);
    };
    if (b.introUrl) await get(b.introUrl, "intro.mp3");
    await get(job.downloadUrl, "episode.mp3");
    if (b.outroUrl) await get(b.outroUrl, "outro.mp3");
    const out = path.join(dir, `episode-${id}-full.mp3`);
    const args: string[] = [];
    for (const f of parts) args.push("-i", f);
    const norm = parts.map((_, i) => `[${i}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`).join(";");
    const join = `${parts.map((_, i) => `[a${i}]`).join("")}concat=n=${parts.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11[out]`;
    await ffmpeg([...args, "-filter_complex", `${norm};${join}`, "-map", "[out]", "-c:a", "libmp3lame", "-b:a", "128k", "-ar", "44100", "-id3v2_version", "3", out]);
    const sizeBytes = (await fs.stat(out)).size;
    const durationSec = Math.round(Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]).catch(() => "0")).trim()) || job.durationSec);
    const servedKey = await uploadBig(out, "audio/mpeg");
    await api("POST", `/api/agent/episode-bookends/${id}/done`, { servedKey, sizeBytes, durationSec, sig: b.sig });
    console.log(`${tag}: done (${Math.round(sizeBytes / 1048576)}MB)`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/episode-bookends/${id}/failed`, {}).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** What a video episode is made of, so the swap can put the same picture size, frame rate and codec back; null for audio only. */
type VideoInfo = { w: number; h: number; fps: string; pix: string; kbps: number; audioRate: number };
async function probeVideo(file: string): Promise<VideoInfo | null> {
  const raw = await run("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", file]).catch(() => "");
  let j: { streams?: Record<string, any>[]; format?: Record<string, any> };
  try { j = JSON.parse(raw); } catch { return null; }
  const vs = (j.streams ?? []).find((x) => x.codec_type === "video" && !x.disposition?.attached_pic);
  if (!vs) return null;
  if (vs.codec_name !== "h264") throw new Error(`the video is ${vs.codec_name}, not H.264: a video episode is only swapped when it is H.264`);
  const as = (j.streams ?? []).find((x) => x.codec_type === "audio");
  const even = (n: number) => n - (n % 2);
  const fps = vs.avg_frame_rate && vs.avg_frame_rate !== "0/0" ? String(vs.avg_frame_rate) : String(vs.r_frame_rate);
  const audioBps = Number(as?.bit_rate) || 128000;
  const vbps = Number(vs.bit_rate) || Math.max((Number(j.format?.bit_rate) || 0) - audioBps, 600000);
  return { w: even(Number(vs.width)), h: even(Number(vs.height)), fps, pix: String(vs.pix_fmt || "yuv420p"), kbps: Math.round(vbps / 1000), audioRate: Number(as?.sample_rate) || 48000 };
}

/**
 * A published episode with the show's voiced intro and outro put on (22 Dec 2026), as one 128k stereo MP3 at podcast
 * loudness: the show's voice reading a line about THIS episode over the show's music (the words come from the episode's own
 * transcript), then the episode untouched, then the show's outro. The original file is never touched: the server keeps it
 * and can put it back. Never throws.
 */
export async function handleEpisodeVoiced(job: Job): Promise<void> {
  const b = job.episodeVoiced!;
  const v = b.voiced;
  const id = b.episodeId;
  const tag = `[episode ${id}] voiced intro and outro`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `epvoiced-${id}-`));
  try {
    console.log(`${tag}: ${job.title}`);
    const get = async (url: string, name: string) => {
      const file = path.join(dir, name);
      await run("curl", ["-s", "-f", "-L", "--retry", "3", "--max-time", "1800", "-A", "MilitaryVoices.ai host", "-o", file, url]);
      if ((await fs.stat(file)).size < 1024) throw new Error(`${name} came back empty`);
      return file;
    };
    const episode = await get(job.downloadUrl, "episode.audio");
    // The words: ours when given, else written from what was said at the start of the episode.
    let introText = (v.introText ?? "").trim();
    if (!introText) {
      let lines: Line[] = job.transcript ?? [];
      if (lines.length < 10) lines = await transcribeWithDeepgram(episode, dir);
      if (lines.length < 3) throw new Error("there wasn't enough speech in the episode to write the intro from");
      introText = await writeIntroLine(v, lines);
    }
    console.log(`${tag}: words: "${introText}"`);
    const voice = path.join(dir, "intro-voice.mp3");
    await speak(v, spoken(v, introText), voice, async (body) => {
      const r = await fetch(`${API_BASE}/api/agent/voiced-tts`, { method: "POST", headers: { "content-type": "application/json", "x-agent-token": AGENT_TOKEN }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(`the voice didn't come back (${r.status}: ${(await r.text()).slice(0, 160)})`);
      return Buffer.from(await r.arrayBuffer());
    });
    const introSound = path.join(dir, "intro-sound.wav");
    await mixIntro(v, voice, introSound, dir);
    const parts = [introSound, episode];
    if (v.outro !== false && v.outroAudioUrl) parts.push(await get(v.outroAudioUrl, "outro.audio"));
    // A video episode stays a video (22 Dec 2026, Andrew: "Put the intro on the video"): the intro and the outro play over
    // the show's card (its background and logo), then the episode's own picture, at the episode's size and frame rate.
    const vinfo = await probeVideo(episode);
    // Where the episode starts: its old opening theme is left out, and our intro is in its place (23 Dec 2026). Audio only.
    const skipSec = Number(v.skipSec) > 0 ? Number(v.skipSec) : 0;
    if (skipSec && vinfo) throw new Error("a video episode can't have its opening left out");
    const out = path.join(dir, vinfo ? `episode-${id}-voiced.mp4` : `episode-${id}-voiced.mp3`);
    if (vinfo) {
      const hasOutro = parts.length > 2;
      const secOf = async (f: string) => Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).catch(() => "0")).trim()) || 0;
      const introDur = await secOf(introSound);
      const outroDur = hasOutro ? await secOf(parts[2]) : 0;
      // A part that measures as nothing would make its still picture run on forever (-t 0 is no limit): stop instead.
      if (!(introDur > 1) || (hasOutro && !(outroDur > 1))) throw new Error(`the intro or outro came out empty (${introDur}s, ${outroDur}s)`);
      const still = path.join(dir, "still.png");
      const bg = v.cardBgUrl ? await get(v.cardBgUrl, "card-bg.img").catch(() => "") : "";
      const logo = v.logoUrl ? await get(v.logoUrl, "card-logo.img").catch(() => "") : "";
      const { w, h } = vinfo;
      if (bg && logo) await ffmpeg(["-i", bg, "-i", logo, "-filter_complex", `[0:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}[b];[1:v]scale=-2:${Math.round(h * 0.34)}[l];[b][l]overlay=(W-w)/2:(H-h)/2,format=rgb24[o]`, "-map", "[o]", "-frames:v", "1", still]);
      else if (bg) await ffmpeg(["-i", bg, "-vf", `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},format=rgb24`, "-frames:v", "1", still]);
      else await ffmpeg(["-f", "lavfi", "-i", `color=c=0x0a1f44:s=${w}x${h}`, "-frames:v", "1", still]);
      const args: string[] = ["-i", introSound, "-i", episode];
      if (hasOutro) args.push("-i", parts[2]);
      const introIdx = hasOutro ? 3 : 2;
      args.push("-loop", "1", "-framerate", vinfo.fps, "-t", introDur.toFixed(3), "-i", still);
      if (hasOutro) args.push("-loop", "1", "-framerate", vinfo.fps, "-t", outroDur.toFixed(3), "-i", still);
      const aIn = hasOutro ? [0, 1, 2] : [0, 1];
      const vIn = hasOutro ? [introIdx, 1, introIdx + 1] : [introIdx, 1];
      const norm = aIn.map((n, i) => `[${n}:a]aresample=${vinfo.audioRate},aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`).join(";");
      const ajoin = `${aIn.map((_, i) => `[a${i}]`).join("")}concat=n=${aIn.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11[aout]`;
      const vnorm = vIn.map((n, i) => `[${n}:v]fps=${vinfo.fps},scale=${w}:${h},setsar=1,format=${vinfo.pix}[v${i}]`).join(";");
      const vjoin = `${vIn.map((_, i) => `[v${i}]`).join("")}concat=n=${vIn.length}:v=1:a=0[vout]`;
      await ffmpeg([...args, "-filter_complex", `${norm};${ajoin};${vnorm};${vjoin}`, "-map", "[vout]", "-map", "[aout]",
        "-c:v", "libx264", "-preset", "medium", "-b:v", `${vinfo.kbps}k`, "-maxrate", `${Math.round(vinfo.kbps * 1.5)}k`, "-bufsize", `${vinfo.kbps * 3}k`, "-pix_fmt", vinfo.pix, "-r", vinfo.fps,
        "-c:a", "aac", "-b:a", "128k", "-ar", String(vinfo.audioRate), "-movflags", "+faststart", out]);
      // The picture must come out the size it went in, with a video stream.
      const back = await probeVideo(out);
      if (!back || back.w !== w || back.h !== h) throw new Error("the finished video didn't come out the same size as the episode");
    } else {
      const args: string[] = [];
      for (const f of parts) args.push("-i", f);
      const cut = skipSec ? `atrim=start=${skipSec.toFixed(2)},asetpts=PTS-STARTPTS,afade=t=in:d=0.1,` : "";
      const norm = parts.map((_, i) => `[${i}:a]${i === 1 ? cut : ""}aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`).join(";");
      const join = `${parts.map((_, i) => `[a${i}]`).join("")}concat=n=${parts.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11[out]`;
      await ffmpeg([...args, "-filter_complex", `${norm};${join}`, "-map", "[out]", "-c:a", "libmp3lame", "-b:a", "128k", "-ar", "44100", "-id3v2_version", "3", out]);
    }
    const sizeBytes = (await fs.stat(out)).size;
    const durationSec = Math.round(Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]).catch(() => "0")).trim()) || 0);
    // The new file must be the intro, the episode (from where it starts) and the outro, all there: a result that isn't is not
    // put in place. The episode is measured here, not read from its row, which can be wrong (episode 46 said 1773 s and was
    // 1660 s, so a good 1711 s result was refused); the new length goes back on the row either way. An intro that came out
    // empty (its music couldn't be read) used to pass, because the outro alone made the file longer (23 Dec 2026).
    const lengthOf = async (f: string) => Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).catch(() => "0")).trim()) || 0;
    const [introSec, episodeSec, outroSec] = [await lengthOf(introSound), await lengthOf(episode), parts[2] ? await lengthOf(parts[2]) : 0];
    const wrong = voicedLengthWrong({ introSec, episodeSec: episodeSec > 30 ? episodeSec : job.durationSec, outroSec, skipSec, finishedSec: durationSec });
    if (wrong) throw new Error(wrong);
    const audioKey = await uploadBig(out, vinfo ? "video/mp4" : "audio/mpeg");
    await api("POST", `/api/agent/episode-voiced/${id}/done`, { claim: v.claim, audioKey, sizeBytes, durationSec, introText, ...(skipSec ? { skipSec } : {}), ...(vinfo ? { video: true } : {}) });
    console.log(`${tag}: done (${Math.round(sizeBytes / 1048576)}MB, ${durationSec}s)`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/episode-voiced/${id}/failed`, { claim: v.claim, error: (err as Error).message }).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * A podcast episode with everything that goes around it put on: the show's intro, a sponsor's spot before and after,
 * the outro, in the order the server gave. One 128k stereo MP3 at podcast loudness; the original is never touched.
 * Never throws.
 */
async function handleEpisodeStitch(job: Job): Promise<void> {
  const b = job.episodeStitch!;
  const id = b.episodeId;
  const tag = `[episode ${id}] stitch (${b.parts.length} parts)`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `epstitch-${id}-`));
  try {
    console.log(`${tag}: ${job.title}`);
    const urls = b.sources?.length ? b.sources : b.parts;
    const files: string[] = [];
    for (let i = 0; i < urls.length; i++) {
      const file = path.join(dir, `part-${i}.audio`);
      await run("curl", ["-s", "-f", "-L", "--retry", "3", "--max-time", "1800", "-A", "MilitaryVoices.ai host", "-o", file, urls[i]]);
      if ((await fs.stat(file)).size < 1024) throw new Error(`part ${i + 1} came back empty`);
      files.push(file);
    }
    // The pieces in play order: a whole file, or a stretch of one (the episode cut where a mid-roll goes).
    const segs = b.segments?.length ? b.segments : files.map((_, i) => ({ src: i } as { src: number; start?: number; end?: number }));
    const out = path.join(dir, `episode-${id}-full.mp3`);
    const args: string[] = [];
    for (const f of files) args.push("-i", f);
    // A file used for more than one piece (the episode, cut around a mid-roll) is split first: a filter input can be read once.
    const uses = new Map<number, number>();
    for (const g of segs) uses.set(g.src, (uses.get(g.src) ?? 0) + 1);
    const split = Array.from(uses).filter(([, n]) => n > 1).map(([src, n]) => `[${src}:a]asplit=${n}${Array.from({ length: n }, (_, k) => `[s${src}_${k}]`).join("")}`);
    const seen = new Map<number, number>();
    const norm = [...split, ...segs.map((g, i) => {
      const k = seen.get(g.src) ?? 0;
      seen.set(g.src, k + 1);
      const label = (uses.get(g.src) ?? 1) > 1 ? `[s${g.src}_${k}]` : `[${g.src}:a]`;
      const cut = g.start != null || g.end != null ? `atrim=${g.start != null ? `start=${g.start}` : ""}${g.start != null && g.end != null ? ":" : ""}${g.end != null ? `end=${g.end}` : ""},asetpts=PTS-STARTPTS,` : "";
      return `${label}${cut}aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`;
    })].join(";");
    const join = `${segs.map((_, i) => `[a${i}]`).join("")}concat=n=${segs.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11[out]`;
    await ffmpeg([...args, "-filter_complex", `${norm};${join}`, "-map", "[out]", "-c:a", "libmp3lame", "-b:a", "128k", "-ar", "44100", "-id3v2_version", "3", out]);
    const sizeBytes = (await fs.stat(out)).size;
    const durationSec = Math.round(Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]).catch(() => "0")).trim()) || job.durationSec);
    const servedKey = await uploadBig(out, "audio/mpeg");
    await api("POST", `/api/agent/episode-bookends/${id}/done`, { servedKey, sizeBytes, durationSec, sig: b.sig, spots: b.spots });
    console.log(`${tag}: done (${Math.round(sizeBytes / 1048576)}MB)`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/episode-bookends/${id}/failed`, {}).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// Links we fetch for media checks: https to the public internet only. A copy of server/publicUrl.ts (this image has no
// server/ beyond textPath); keep the two in step.
/** The eight 16-bit groups of an IPv6 address, or null. */
function v6groups(ip: string): number[] | null {
  let s = ip.toLowerCase().split("%")[0];
  const dotted = s.match(/^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(2).map(Number);
    s = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const part = (h: string) => (h ? h.split(":").map((x) => (/^[0-9a-f]{1,4}$/.test(x) ? parseInt(x, 16) : NaN)) : []);
  const head = part(halves[0]);
  const tail = halves.length === 2 ? part(halves[1]) : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 1 ? fill !== 0 : fill < 1) return null;
  const g = [...head, ...Array(fill).fill(0), ...tail];
  return g.length === 8 && g.every((x) => Number.isInteger(x)) ? g : null;
}

/** True for any address we must never fetch from. Anything that isn't an IP address counts as private. */
function ipIsPrivate(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && c === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (!net.isIPv6(ip)) return true;
  const g = v6groups(ip);
  if (!g) return true;
  const v4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  if (g.slice(0, 5).every((x) => x === 0)) {
    if (g[5] === 0xffff) return ipIsPrivate(v4(g[6], g[7])); // ::ffff:a.b.c.d
    if (g[5] === 0) return g[6] === 0 ? true : ipIsPrivate(v4(g[6], g[7])); // ::, ::1, ::a.b.c.d
    return true;
  }
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return ipIsPrivate(v4(g[6], g[7])); // NAT64
  if (g[0] === 0x2002) return ipIsPrivate(v4(g[1], g[2])); // 6to4
  return (
    (g[0] & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (g[0] & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (g[0] & 0xffc0) === 0xfec0 || // fec0::/10 old site-local
    (g[0] & 0xff00) === 0xff00 || // multicast
    (g[0] === 0x2001 && g[1] === 0x0db8) // documentation
  );
}

/**
 * Check a link before anyone fetches it: https on the normal port, no user:password, and every address its host
 * resolves to on the public internet. Returns the parsed link and the address to fetch from. Throws a plain Error.
 */
async function publicHttpsAddress(raw: string): Promise<{ url: URL; address: string }> {
  let url: URL;
  try {
    url = new URL(String(raw ?? "").trim());
  } catch {
    throw new Error("That isn't a link.");
  }
  if (url.protocol !== "https:") throw new Error("Only https links can be fetched.");
  if (url.username || url.password) throw new Error("Links with a name and password in them can't be fetched.");
  if (url.port && url.port !== "443") throw new Error("Only links on the normal https port can be fetched.");
  const host = url.hostname.replace(/^\[(.*)\]$/, "$1");
  let addresses: string[];
  if (net.isIP(host)) addresses = [host];
  else {
    try {
      addresses = (await dns.lookup(host, { all: true, verbatim: true })).map((a) => a.address);
    } catch {
      throw new Error("That link's site can't be found.");
    }
  }
  if (!addresses.length || addresses.some(ipIsPrivate)) throw new Error("That link points at a private address, so it can't be fetched.");
  // IPv4 first when there is one: the fetch is pinned to this address, and not every box has an IPv6 route.
  return { url, address: addresses.find((a) => net.isIPv4(a)) ?? addresses[0] };
}

// The lines a creator sees, kept in step with MEDIA_REFUSED in shared/mediaCheck.ts (this image has no shared/).
const MEDIA_REFUSED = {
  unreadable: "This file won't play: it has no video or sound we can read.",
  partway: "It stops playing partway through.",
  tooShort: "It's too short to play: under half a second.",
  tooLong: "It's over 3 hours long. Trim it and add it again.",
} as const;
const MEDIA_MAX_SEC = 3 * 3600;

/**
 * Run of show v2, Packet B3 (29 Nov 2026): a file a creator added to a show (an intro video, a sponsor spot, a clip),
 * checked before it can go on air. It must open, play at the start and play at the end (a cut-short upload has a header
 * that promises more than the file holds). Loudness is measured (EBU R128) so the console can level it. Anything over
 * 1080p, HDR or 10-bit, or not H.264 (4:2:0) with AAC/MP3 in an MP4, gets a playable copy, uploaded to the recordings
 * bucket. Refusals are the file's fault and final; anything else is reported as failed and tried again later. Never throws.
 */
async function handleMediaCheck(job: Job): Promise<void> {
  const id = job.mediaCheck!.id;
  const tag = `[media check ${id}]`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `mediacheck-${id}-`));
  try {
    console.log(`${tag} ${job.title}`);
    const src = path.join(dir, "source");
    // https to a public address only, pinned to the address we checked (--resolve, so a second DNS answer can't swap
    // it), no proxy, and no redirects: our signed storage links never redirect, so a 3xx is refused, not followed.
    const { url: dl, address } = await publicHttpsAddress(job.downloadUrl);
    const host = dl.hostname.replace(/^\[(.*)\]$/, "$1");
    const pin = net.isIP(host) ? [] : ["--resolve", `${host}:443:${net.isIPv6(address) ? `[${address}]` : address}`];
    const status = (await run("curl", ["-s", "-f", "--proto", "=https", "--noproxy", "*", ...pin, "--retry", "3", "--retry-delay", "3", "--max-time", "3600", "--max-filesize", String(8 * 1024 ** 3), "-w", "%{http_code}", "-o", src, dl.toString()])).trim();
    if (status !== "200") throw new Error(`the link answered ${status || "nothing"}, not the file (redirects aren't followed)`);
    type Stream = { codec_type?: string; codec_name?: string; width?: number; height?: number; pix_fmt?: string; color_transfer?: string; avg_frame_rate?: string; disposition?: { attached_pic?: number } };
    let info: { streams?: Stream[]; format?: { duration?: string; format_name?: string } } = {};
    try {
      info = JSON.parse(await runNow("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height,pix_fmt,color_transfer,avg_frame_rate:stream_disposition=attached_pic:format=duration,format_name", "-of", "json", src]));
    } catch {
      info = {};
    }
    const streams = info.streams ?? [];
    // An MP3's cover art is a "video" stream too; it isn't one.
    const v = streams.find((x) => x.codec_type === "video" && !x.disposition?.attached_pic);
    const a = streams.find((x) => x.codec_type === "audio");
    const durationSec = Number(info.format?.duration) || 0;
    const [fn, fd] = String(v?.avg_frame_rate ?? "0/1").split("/").map(Number);
    const measured = {
      durationSec: durationSec ? Math.round(durationSec * 100) / 100 : null,
      width: v?.width ?? null,
      height: v?.height ?? null,
      videoCodec: v?.codec_name ?? null,
      audioCodec: a?.codec_name ?? null,
      fps: fn > 0 && fd > 0 ? Math.round((fn / fd) * 100) / 100 : null,
      hasVideo: !!v,
      hasAudio: !!a,
    };
    const refuse = async (reason: string) => {
      console.log(`${tag} refused: ${reason}`);
      await api("POST", `/api/agent/media-checks/${id}/done`, { ok: false, reason, ...measured });
    };
    if (!v && !a) return refuse(MEDIA_REFUSED.unreadable);
    if (durationSec > 0 && durationSec < 0.5) return refuse(MEDIA_REFUSED.tooShort);
    if (durationSec > MEDIA_MAX_SEC) return refuse(MEDIA_REFUSED.tooLong);

    // Decode the first and last few seconds; how far each got says whether it plays.
    const decoded = async (from: number, secs: number): Promise<number> => {
      const out = await run("ffmpeg", ["-hide_banner", "-v", "error", "-nostats", "-progress", "pipe:1", ...(from > 0 ? ["-ss", String(from)] : []), "-i", src, "-t", String(secs), "-f", "null", "-"]).catch(() => "");
      const us = [...out.matchAll(/out_time_us=(\d+)/g)].map((m) => Number(m[1]));
      return us.length ? Math.max(...us) / 1e6 : 0;
    };
    const window = Math.min(5, durationSec || 5);
    const head = await decoded(0, window);
    if (head < Math.min(0.3, window * 0.5)) return refuse(MEDIA_REFUSED.unreadable);
    if (durationSec > 10) {
      const tail = await decoded(Math.max(0, durationSec - 5), 5);
      if (tail < 1) return refuse(MEDIA_REFUSED.partway);
    }

    // Loudness. The summary is at info level, so this runs without the error-only flag.
    let lufs: number | null = null, truePeakDb: number | null = null;
    if (a) {
      const log = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", src, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"]).catch(() => "");
      const summary = log.slice(log.lastIndexOf("Summary:"));
      const i = /I:\s+(-?[\d.]+|-inf)\s+LUFS/.exec(summary)?.[1];
      const p = /Peak:\s+(-?[\d.]+|-inf)\s+dBFS/.exec(summary)?.[1];
      lufs = i && i !== "-inf" ? Number(i) : null;
      truePeakDb = p && p !== "-inf" ? Number(p) : null;
    }

    // A playable copy when browsers and the console can't be counted on to play it as it is.
    const hdr = /arib-std-b67|smpte2084/.test(v?.color_transfer ?? "");
    const deep = /10|12/.test(v?.pix_fmt ?? "");
    const big = !!v && Math.min(v.width ?? 0, v.height ?? 0) > 1080;
    const videoOk = !v || (v.codec_name === "h264" && /^yuvj?420p$/.test(v.pix_fmt ?? "") && !hdr && !big);
    const audioOk = !a || ["aac", "mp3"].includes(a.codec_name ?? "");
    const fmt = info.format?.format_name ?? "";
    const boxOk = v ? /mp4|mov/.test(fmt) : /mp3|mp4|mov/.test(fmt);
    let fixed: { key: string; width: number | null; height: number | null; sizeBytes: number } | null = null;
    if (!videoOk || !audioOk || !boxOk) {
      const out = path.join(dir, v ? "playable.mp4" : "playable.m4a");
      const fit = big ? ((v!.height ?? 0) > (v!.width ?? 0) ? ",scale=1080:-2" : ",scale=-2:1080") : "";
      const tags = ["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"];
      const audio = !a ? [] : a.codec_name === "aac" ? ["-c:a", "copy"] : ["-c:a", "aac", "-b:a", "192k"];
      const encode = (vf: string | null) => run("ffmpeg", ["-hide_banner", "-y", "-loglevel", "error", "-i", src,
        ...(v ? ["-map", "0:v:0"] : []), ...(a ? ["-map", "0:a:0"] : []),
        ...(!v ? ["-vn"] : vf === null ? ["-c:v", "copy"] : ["-vf", `${vf},setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709`, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", ...tags]),
        ...audio, "-movflags", "+faststart", out]);
      const started = Date.now();
      if (!v || videoOk) await encode(null);
      else if (hdr) {
        await encode(`zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p${fit}`)
          .catch((err: Error) => { console.warn(`${tag} tone-mapping unavailable (${err.message.slice(0, 120)}) — 8-bit without it`); return encode(`format=yuv420p${fit}`); });
      } else await encode(`format=yuv420p${fit}`);
      const dims = (await runNow("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", out]).catch(() => "")).trim().split(",").map(Number);
      // A browser-recorded webm often has no duration in its header (PM, 1 Dec: an 8 s part kept 300 s). The copy we
      // just wrote has one, so it's the file's length; and the too-long rule applies to it like any other file.
      if (!measured.durationSec) {
        const copySec = Number((await runNow("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]).catch(() => "")).trim()) || 0;
        if (copySec > 0) {
          measured.durationSec = Math.round(copySec * 100) / 100;
          console.log(`${tag} no duration in the upload; the playable copy is ${measured.durationSec}s`);
          if (copySec < 0.5) return refuse(MEDIA_REFUSED.tooShort);
          if (copySec > MEDIA_MAX_SEC) return refuse(MEDIA_REFUSED.tooLong);
        }
      }
      const sizeBytes = (await fs.stat(out)).size;
      const key = await uploadBig(out, v ? "video/mp4" : "audio/mp4");
      fixed = { key, width: dims[0] > 0 ? dims[0] : null, height: dims[1] > 0 ? dims[1] : null, sizeBytes };
      console.log(`${tag} playable copy made in ${Math.round((Date.now() - started) / 1000)}s (${[!videoOk && "video", !audioOk && "audio", !boxOk && "container"].filter(Boolean).join(", ")})`);
    }
    await api("POST", `/api/agent/media-checks/${id}/done`, { ok: true, ...measured, lufs, truePeakDb, fixed });
    console.log(`${tag} ok (${measured.width ?? "-"}×${measured.height ?? "-"} ${measured.videoCodec ?? "no video"}/${measured.audioCodec ?? "no audio"}, ${lufs ?? "-"} LUFS${fixed ? ", fixed" : ""})`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/media-checks/${id}/failed`, { error: (err as Error).message.slice(0, 300) }).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * A MilitaryVoices Radio show cut out of the day's recording: 720p mp4, the station's red LIVE badge covered, read from
 * storage by ranged requests so the big file is never downloaded. It becomes a recording in the host's Library. Never throws.
 */
async function handleRadioCut(job: Job): Promise<void> {
  const b = job.radioCut!;
  const tag = `[radio show ${b.signupId}] cut`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `radiocut-${b.signupId}-`));
  try {
    console.log(`${tag}: ${job.title} (${Math.round(b.dur / 60)} min)`);
    const out = path.join(dir, `show-${b.signupId}.mp4`);
    await ffmpeg(["-ss", String(b.ss), "-i", job.downloadUrl, "-t", String(b.dur), "-vf", "scale=-2:720,drawbox=x=16:y=10:w=110:h=52:color=0x00053b:t=fill", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-movflags", "+faststart", out]);
    const sizeBytes = (await fs.stat(out)).size;
    const durationSec = Math.round(Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]).catch(() => "0")).trim()) || 0);
    if (durationSec < 60) throw new Error(`the cut came out ${durationSec}s long`);
    const key = await uploadBig(out, "video/mp4");
    // A co-host gets a file of their own.
    const key2 = (b.copies ?? 1) > 1 ? await uploadBig(out, "video/mp4") : "";
    await api("POST", `/api/agent/radio-cut/${b.signupId}/done`, { key, key2, sizeBytes, durationSec });
    console.log(`${tag}: done (${Math.round(sizeBytes / 1048576)}MB, ${durationSec}s)`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/radio-cut/${b.signupId}/failed`, {}).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Separate tracks (Pro, 22 Dec 2026): each person's parts lined up on the composite and padded to its length, one MP4
 * and one WAV per person (the WAV alone when only mics were recorded), and a zip of the WAVs. See agent/tracksAlign.ts.
 * Never throws.
 */
async function handleTracks(job: Job): Promise<void> {
  const t = job.tracks!;
  const tag = `[tracks ${t.recordingId}]`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `tracks-${t.id}-`));
  // The main recording may have failed: then the earliest part is 0:00 and the longest reach is the length.
  const t0 = t.mainStartMs || Math.min(...t.people.flatMap((p) => p.parts.map((x) => x.startMs)));
  // The composite file's own length when there is one: LiveKit's end − start came out 1.3 s short (recording 579).
  const probed = t.mainUrl && t.mainDurSec > 0
    ? Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", t.mainUrl]).catch(() => "")).trim()) || 0
    : 0;
  const durSec = probed > 0 ? probed : t.mainDurSec > 0 ? t.mainDurSec
    : Math.max(1, ...t.people.flatMap((p) => p.parts.map((x) => (x.startMs - t0) / 1000 + x.durationSec)));
  const timeline = { mainUrl: t.mainDurSec > 0 ? t.mainUrl : "", mainStartMs: t0, mainDurSec: durSec };
  // About 1.6 Mbps of video and a 48 kHz WAV per person, with room to spare.
  const release = await reserveTmp(Math.round(durSec * t.people.length * (200_000 + 96_000) * 1.4) + 50e6, tag);
  try {
    console.log(`${tag}: ${t.people.length} people, ${Math.round(durSec / 60)} min`);
    const probe = async (url: string) => {
      const out = await run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", url]).catch(() => "");
      return { v: /video/.test(out), a: /audio/.test(out) };
    };
    // Each file's whole sound at 8 kHz, from its start (never a seek: see placePart). An hour is about 58 MB.
    let n = 0;
    const sound = async (url: string, fillGaps = false) => {
      const raw = path.join(dir, `env-${++n}.raw`);
      await ffmpeg([...(fillGaps ? KEEP_GAPS : []), "-i", url, "-vn", ...(fillGaps ? ["-af", `aresample=${FILL_GAPS}`] : []), "-ac", "1", "-ar", "8000", "-f", "s16le", raw]).catch(() => {});
      const buf = await fs.readFile(raw).catch(() => Buffer.alloc(0));
      await fs.rm(raw, { force: true }).catch(() => {});
      return soundOf(buf);
    };
    const mainEnv = timeline.mainUrl ? await sound(timeline.mainUrl) : null;
    const used = new Set<string>();
    const notes: string[] = [];
    const out: { person: string; name: string; mp4Key: string; wavKey: string; durationSec: number; offsets: PartOffset[]; wav: string | null }[] = [];
    // Everyone is placed first, so a part with no match of its own can go by the others.
    const people = [];
    for (const p of t.people) {
      const placed = [];
      for (const part of p.parts) {
        const has = await probe(part.url);
        const mic = p.kind === "audio";
        const withSound = has.a && p.kind !== "video";
        // A copied mic starts with the first sound it sent, so its own length says how late that was.
        const fileSec = mic && withSound ? Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", part.url]).catch(() => "")).trim()) || 0 : 0;
        const late = fileSec > 0 && part.spanSec ? Math.max(0, part.spanSec - fileSec) : 0;
        const env = withSound && mainEnv ? await sound(part.url, mic) : null;
        const off = placePart(part, timeline.mainStartMs, env, mainEnv, late);
        placed.push({ url: part.url, durationSec: fileSec || part.durationSec, hasVideo: has.v, hasAudio: withSound, fillGaps: mic, off, env });
      }
      people.push({ p, placed });
    }
    followOthers(people.flatMap((x) => x.placed.map((y) => y.off)));
    for (const { p, placed } of people) {
      for (const { off, env } of placed) {
        off.checks = stretchChecks(env, mainEnv, off.usedSec);
        const by = nudge(off);
        if (by) {
          off.usedSec = Math.round((off.usedSec + by) * 1000) / 1000;
          off.checks = stretchChecks(env, mainEnv, off.usedSec);
        }
        const slip = off.checks.filter((c) => c.offMs !== null && Math.abs(c.offMs) > CHECK_MAX_MS);
        if (slip.length) notes.push(`${p.name} part ${off.part} slips: ${slip.map((c) => `${c.offMs} ms at ${Math.round(c.atSec)} s`).join(", ")}`);
        console.log(`${tag}: ${p.name} part ${off.part}: stamp ${off.stampSec}s, sound ${off.soundSec ?? "-"}s (score ${off.score}), using ${off.how}, ${off.usedSec}s`);
      }
      const kept = dropDoubles(placed.map((x) => ({ ...x, at: x.off.usedSec })));
      if (!kept.length) continue;
      if (p.kind === "audio" && !kept.some((k) => k.hasAudio)) {
        notes.push(`${p.name}'s mic never sent any sound, so there's no file for them`);
        continue;
      }
      let base = safeName(p.name);
      for (let i = 2; used.has(base); i++) base = `${safeName(p.name)}-${i}`;
      used.add(base);
      const mp4 = p.kind === "audio" ? null : path.join(dir, `${base}.mp4`);
      const wav = kept.some((k) => k.hasAudio) ? path.join(dir, `${base}.wav`) : null;
      await ffmpeg(padArgs(kept, durSec, { mp4, wav }));
      const mp4Key = mp4 ? await uploadBig(mp4, "video/mp4") : "";
      const wavKey = wav ? await uploadBig(wav, "audio/wav") : "";
      if (mp4) await fs.rm(mp4, { force: true }).catch(() => {});
      out.push({ person: p.person, name: p.name, mp4Key, wavKey, durationSec: Math.round(durSec), offsets: placed.map((x) => x.off), wav });
    }
    // One zip of the WAVs, when it fits in a single upload.
    let zipKey = "";
    const wavs = out.map((o) => o.wav).filter((w): w is string => !!w);
    if (wavs.length) {
      const zip = path.join(dir, "tracks.zip");
      await run("zip", ["-q", "-j", "-1", zip, ...wavs]);
      const size = (await fs.stat(zip)).size;
      if (size < 4.9e9) zipKey = await uploadBig(zip, "application/zip");
      else notes.push(`the zip came to ${(size / 1e9).toFixed(1)} GB, past the 5 GB upload limit, so the WAVs are separate downloads only`);
    }
    await api("POST", `/api/agent/tracks/${t.id}/done`, { people: out.map(({ wav: _w, ...r }) => r), zipKey, notes });
    console.log(`${tag}: done`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/tracks/${t.id}/failed`, { error: (err as Error).message.slice(0, 300) }).catch(() => {});
  } finally {
    release();
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * A podcast episode from a Library video: the sound only, as a 128k stereo
 * MP3 at podcast loudness (-16 LUFS, what Apple and Spotify play at), then
 * into storage for the feed. Never throws.
 */
async function handleEpisodeAudio(job: Job): Promise<void> {
  const id = job.episodeAudio!.episodeId;
  const tag = `[episode ${id}] audio`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `epaudio-${id}-`));
  try {
    console.log(`${tag}: ${job.title}${job.episodeAudio!.copy ? " (copying from the old host)" : ""}`);
    if (job.episodeAudio!.copy) {
      // A moved show's episode: the file as it is, from the old host into our storage.
      const mime = job.episodeAudio!.mime || "audio/mpeg";
      const file = path.join(dir, `episode-${id}.${/mp4|m4a|aac/.test(mime) ? "m4a" : "mp3"}`);
      await run("curl", ["-s", "-f", "-L", "--retry", "3", "--max-time", "1800", "-A", "MilitaryVoices.ai host transfer", "-o", file, job.downloadUrl]);
      const sizeBytes = (await fs.stat(file)).size;
      if (sizeBytes < 1024) throw new Error("the old host sent an empty file");
      const audioKey = await uploadBig(file, mime);
      await api("POST", `/api/agent/episode-audio/${id}/done`, { audioKey, sizeBytes, copy: true });
      console.log(`${tag}: copied (${Math.round(sizeBytes / 1048576)}MB)`);
      return;
    }
    const out = path.join(dir, `episode-${id}.mp3`);
    await ffmpeg(["-i", job.downloadUrl, "-vn", "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ac", "2", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "128k", "-id3v2_version", "3", out]);
    const sizeBytes = (await fs.stat(out)).size;
    const durationSec = Math.round(Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]).catch(() => "0")).trim()) || job.durationSec);
    const audioKey = await uploadBig(out, "audio/mpeg");
    await api("POST", `/api/agent/episode-audio/${id}/done`, { audioKey, sizeBytes, durationSec });
    console.log(`${tag}: done (${Math.round(sizeBytes / 1048576)}MB)`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/episode-audio/${id}/failed`, { error: (err as Error).message }).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * An episode's picture: a still from its video, a little way in (past any
 * intro), the most typical frame of a few seconds there so it isn't mid-blink
 * or a black cut. The server crops it square around the people. Never throws.
 */
/**
 * A living photo, made smaller for phones: 720p, no sound, H.264 that starts
 * playing as it loads. Kling's own is 1440p and about 13 MB for five seconds.
 */
async function handleLivingSqueeze(job: Job): Promise<void> {
  const id = job.livingSqueeze!.pageId;
  // A talking intro keeps its sound; a living photo has none.
  const intro = job.livingSqueeze!.kind === "intro";
  const tag = `[page ${id}] ${intro ? "talking intro" : "living photo"}`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `living-${id}-`));
  try {
    const out = path.join(dir, "living.mp4");
    await ffmpeg(["-i", job.downloadUrl, "-vf", "scale='min(720,iw)':-2", "-c:v", "libx264", "-preset", "medium", "-crf", "26", "-pix_fmt", "yuv420p", ...(intro ? ["-c:a", "aac", "-b:a", "96k"] : ["-an"]), "-movflags", "+faststart", out]);
    const mp4 = await fs.readFile(out);
    await api("POST", `/api/agent/living-squeeze/${id}/done${intro ? "?kind=intro" : ""}`, { mp4: mp4.toString("base64") });
    console.log(`${tag}: done (${Math.round(mp4.length / 1024)} KB)`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/living-squeeze/${id}/failed${intro ? "?kind=intro" : ""}`, {}).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function handleEpisodeStill(job: Job): Promise<void> {
  const id = job.episodeStill!.episodeId;
  const tag = `[episode ${id}] still`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `epstill-${id}-`));
  try {
    const out = path.join(dir, "still.jpg");
    const dur = job.durationSec > 0 ? job.durationSec : 600;
    let jpeg: Buffer | null = null;
    for (const at of [Math.min(Math.max(dur * 0.12, 8), 180), dur * 0.35, dur * 0.6]) {
      await fs.rm(out, { force: true }).catch(() => {});
      await ffmpeg(["-ss", String(Math.floor(at)), "-i", job.downloadUrl, "-vf", "thumbnail=90,scale='min(1920,iw)':-2", "-frames:v", "1", "-q:v", "2", out]).catch(() => {});
      const buf = await fs.readFile(out).catch(() => null);
      // A near-empty JPEG is a black or blank frame: try further in.
      if (buf && buf.length > 25_000) { jpeg = buf; break; }
    }
    if (!jpeg) throw new Error("no usable frame (audio only, or all dark)");
    await api("POST", `/api/agent/episode-still/${id}/done`, { jpeg: jpeg.toString("base64") });
    console.log(`${tag}: done`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/episode-still/${id}/failed`, {}).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * An audio-only podcast episode as a video, so Pōstify can clip it and Social can post it: its cover art on a soft, darkened
 * copy of itself, and a moving sound wave under it. 720p, H.264, plays as it loads. Never throws.
 */
async function handleEpisodeVideo(job: Job): Promise<void> {
  const id = job.episodeVideo!.episodeId;
  const tag = `[episode ${id}] video`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `epvideo-${id}-`));
  try {
    console.log(`${tag}: ${job.title}`);
    const art = path.join(dir, "art.jpg");
    const audio = path.join(dir, "audio.src");
    // The cover art (any picture type becomes a JPEG; none or unreadable: a plain navy card).
    let haveArt = false;
    if (job.episodeVideo!.artUrl) {
      await run("curl", ["-s", "-f", "-L", "--retry", "3", "--max-time", "120", "-o", path.join(dir, "art.src"), job.episodeVideo!.artUrl]).catch(() => {});
      haveArt = await ffmpeg(["-i", path.join(dir, "art.src"), "-frames:v", "1", art]).then(() => true).catch(() => false);
    }
    if (!haveArt) await ffmpeg(["-f", "lavfi", "-i", "color=c=0x053877:s=1080x1080", "-frames:v", "1", art]);
    await run("curl", ["-s", "-f", "-L", "--retry", "3", "--max-time", "1800", "-o", audio, job.downloadUrl]);
    const out = path.join(dir, `episode-${id}.mp4`);
    const graph = [
      "[0:v]split[a][b]",
      "[a]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,boxblur=30:4,eq=brightness=-0.32,drawbox=x=0:y=520:w=1280:h=200:color=black@0.5:t=fill[bg]",
      "[b]scale=440:440:force_original_aspect_ratio=increase,crop=440:440[fg]",
      "[bg][fg]overlay=(W-w)/2:50[v1]",
      "[1:a]aformat=channel_layouts=mono,showwaves=s=1100x160:mode=cline:scale=sqrt:draw=full:colors=white:rate=25[w]",
      "[v1][w]overlay=(W-w)/2:540:format=auto,format=yuv420p[v]",
    ].join(";");
    await ffmpeg(["-loop", "1", "-framerate", "25", "-i", art, "-i", audio, "-filter_complex", graph, "-map", "[v]", "-map", "1:a", "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-r", "25", "-c:a", "aac", "-b:a", "128k", "-shortest", "-movflags", "+faststart", out]);
    const sizeBytes = (await fs.stat(out)).size;
    const durationSec = Math.round(Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]).catch(() => "0")).trim()) || job.durationSec);
    const videoKey = await uploadBig(out, "video/mp4");
    await api("POST", `/api/agent/episode-video/${id}/done`, { videoKey, sizeBytes, durationSec });
    console.log(`${tag}: done (${Math.round(sizeBytes / 1048576)}MB)`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/episode-video/${id}/failed`, { error: (err as Error).message }).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Ask my show: an episode's words, for the AI to answer listeners from. Never throws. */
async function handleTranscript(job: Job): Promise<void> {
  const id = job.transcriptJob!.id;
  const tag = `[transcript ${id}]`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `tr-${id}-`));
  try {
    console.log(`${tag} ${job.title}`);
    // Sound only, read straight from the link: never the whole file on disk. A 7GB video episode (Oscar Mike 514,
    // 21 Nov) downloaded whole filled Render's 2GB /tmp, and Render replaced the instance every hour as it retried.
    // Mono 16kHz MP3 is ~30MB an hour, plenty for speech-to-text.
    const file = path.join(dir, "episode.mp3");
    await ffmpeg(["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "10", "-i", job.downloadUrl, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "64k", file]);
    const lines = await transcribeWithScribe(file, dir).catch(async (err) => {
      console.warn(`${tag} Scribe failed: ${err.message} — falling back`);
      if (process.env.DEEPGRAM_API_KEY) return transcribeWithDeepgram(file, dir);
      return transcribeLocally(file, dir);
    });
    await api("POST", `/api/agent/transcripts/${id}/done`, { lines });
    console.log(`${tag} done (${lines.length} lines)`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/transcripts/${id}/failed`, { error: (err as Error).message }).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * One show's segment from the day's broadcast recording: seek to its slot and keep its
 * minutes, sound only, at podcast loudness. The input seek reads only what's needed of a
 * sixteen-hour file. Never throws.
 */
async function handleSegmentCut(job: Job): Promise<void> {
  const c = job.segmentCut!;
  const tag = `[segment ${c.id}] ${job.title}`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `segment-${c.id}-`));
  try {
    console.log(`${tag}: ${Math.round(c.durationSec / 60)} min from ${Math.round(c.startSec / 60)} min in`);
    const out = path.join(dir, `segment-${c.id}.mp3`);
    await ffmpeg(["-ss", String(c.startSec), "-i", job.downloadUrl, "-t", String(c.durationSec), "-vn", "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ac", "2", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "128k", "-id3v2_version", "3", out]);
    const durationSec = Math.round(Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]).catch(() => "0")).trim()) || c.durationSec);
    if (durationSec < 30) throw new Error("the recording had almost nothing at that time");
    const audioKey = await uploadBig(out, "audio/mpeg");
    await api("POST", `/api/agent/segment-cuts/${c.id}/done`, { audioKey, durationSec });
    console.log(`${tag}: done (${Math.round(durationSec / 60)} min)`);
  } catch (err) {
    console.warn(`${tag} failed: ${(err as Error).message}`);
    await api("POST", `/api/agent/segment-cuts/${c.id}/failed`, { error: (err as Error).message }).catch(() => {});
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * An iPhone video in HDR (Dolby Vision / HLG, 10-bit HEVC) becomes ordinary
 * 8-bit SDR before anything else touches it. Left as it was, every encode
 * after it kept the 10 bits: the clean episode came out as H.264 High 10,
 * which no browser plays, so Riccoh's player showed a black screen (23 Oct).
 * Tone-mapped where this ffmpeg can (zscale); otherwise just 8-bit, which
 * plays, a little flat. Capped at 1080p in the same pass. Never fatal.
 */
async function toSdr(source: string, job: Job): Promise<void> {
  const probe = await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,pix_fmt,color_transfer", "-of", "csv=p=0", source]).catch(() => "");
  const [w, h, pixFmt = "", transfer = ""] = probe.trim().split(",");
  const hdr = /arib-std-b67|smpte2084/.test(transfer);
  if (!hdr && !/10|12/.test(pixFmt)) return;
  const fit = Math.min(Number(w), Number(h)) > 1080 ? (Number(h) > Number(w) ? ",scale=1080:-2" : ",scale=-2:1080") : "";
  console.log(`[${job.recordingId}] ${hdr ? "HDR" : "10-bit"} video (${pixFmt}, ${transfer || "no transfer tag"}) — making a standard copy first`);
  progress(job.recordingId, { stage: "download", pct: 100, detail: "converting an HDR phone video" });
  const out = `${source}.sdr.mp4`;
  const tags = ["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"];
  // setparams too: the output flags alone left it labelled HLG, and players then treat it as HDR.
  const encode = (vf: string) => run("ffmpeg", ["-y", "-loglevel", "error", "-i", source, "-map", "0:v:0", "-map", "0:a?", "-vf", `${vf},setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709`, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", ...tags, "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out]);
  const started = Date.now();
  try {
    await encode(hdr
      ? `zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p${fit}`
      : `format=yuv420p${fit}`)
      .catch((err: Error) => {
        console.warn(`[${job.recordingId}] tone-mapping unavailable (${err.message.slice(0, 120)}) — 8-bit without it`);
        return encode(`format=yuv420p${fit}`);
      });
    await fs.rename(out, source);
    console.log(`[${job.recordingId}] standard copy made in ${Math.round((Date.now() - started) / 1000)}s`);
  } catch (err) {
    console.warn(`[${job.recordingId}] couldn't make a standard copy (${(err as Error).message}) — carrying on with the original`);
    await fs.rm(out, { force: true }).catch(() => {});
  }
}

/**
 * Bigger than 1080p (a 4K camera file) is cut down to 1080p before anything
 * else touches it. On 5 Oct one 4K episode held the whole queue for hours:
 * every render and the clean episode ran at four times the pixels for clips
 * that end up 1080 tall anyway. Never fatal: if the copy fails, the original
 * carries on as before.
 */
async function fitTo1080(source: string, job: Job): Promise<void> {
  const probe = await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", source]).catch(() => "");
  const [w, h] = probe.trim().split(",").map(Number);
  if (!(w > 0 && h > 0) || Math.min(w, h) <= 1080) return;
  const portrait = h > w;
  console.log(`[${job.recordingId}] ${w}×${h} — making a 1080p copy first`);
  progress(job.recordingId, { stage: "download", pct: 100, detail: "making a 1080p copy of a 4K file" });
  const out = `${source}.1080.mp4`;
  const started = Date.now();
  try {
    await run("ffmpeg", ["-y", "-loglevel", "error", "-i", source, "-vf", portrait ? "scale=1080:-2" : "scale=-2:1080", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "copy", "-movflags", "+faststart", out]);
    await fs.rename(out, source);
    console.log(`[${job.recordingId}] 1080p copy made in ${Math.round((Date.now() - started) / 1000)}s`);
  } catch (err) {
    console.warn(`[${job.recordingId}] couldn't make a 1080p copy (${(err as Error).message}) — carrying on with the original`);
    await fs.rm(out, { force: true }).catch(() => {});
  }
}

async function handle(job: Job): Promise<void> {
  if (job.layoutProbe) return handleLayoutProbe(job);
  if (job.segmentCut) return handleSegmentCut(job);
  if (job.transcriptJob) return handleTranscript(job);
  if (job.episodeAudio) return handleEpisodeAudio(job);
  if (job.mediaCheck) return handleMediaCheck(job);
  if (job.radioCut) return handleRadioCut(job);
  if (job.tracks) return handleTracks(job);
  if (job.episodeBookends) return handleEpisodeBookends(job);
  if (job.episodeVoiced) return handleEpisodeVoiced(job);
  if (job.episodeStitch) return handleEpisodeStitch(job);
  if (job.episodeStill) return handleEpisodeStill(job);
  if (job.episodeVideo) return handleEpisodeVideo(job);
  if (job.livingSqueeze) return handleLivingSqueeze(job);
  if (job.musicMix) return handleMusic(job);
  if (job.importFrom) return handleImport(job);
  if (job.episodeEdit) return handleEpisodeEdit(job);
  if (job.suggestEdits) return handleSuggest(job);
  if (job.clipEdit) return handleEdit(job);
  if (job.cleanOnly) return handleClean(job);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `clip-${job.recordingId}-`));
  let releaseTmp: () => void = () => {};
  try {
    console.log(`[${job.recordingId}] ${job.show} — ${Math.round(job.durationSec)}s`);

    // Narrated, because it is the longest silent stretch in the job. Eighty
    // megabytes over a domestic connection is minutes, and a log that says
    // nothing between "here is the job" and "here is the transcript" reads as
    // a hang — which is how three separate runs got killed at exactly the
    // point where they were working correctly.
    const source = path.join(dir, "segment.mp4");
    const res = await fetch(job.downloadUrl);
    if (!res.ok || !res.body) throw new Error(`couldn't download the recording: ${res.status}`);
    const total = Number(res.headers.get("content-length") || 0);
    releaseTmp = await reserveTmp(total, `[${job.recordingId}]`);
    const started = Date.now();
    let got = 0;
    let shown = 0;
    const meter = new Transform({
      transform(chunk, _enc, cb) {
        got += chunk.length;
        const mb = got / 1048576;
        if (mb - shown >= 10) {
          shown = mb;
          const rate = mb / ((Date.now() - started) / 1000);
          const of = total ? ` of ${(total / 1048576).toFixed(0)}MB` : "";
          console.log(`[${job.recordingId}]   downloaded ${mb.toFixed(0)}MB${of} · ${rate.toFixed(1)}MB/s`);
          if (total) progress(job.recordingId, { stage: "download", pct: (got / total) * 100 });
        }
        cb(null, chunk);
      },
    });
    console.log(`[${job.recordingId}] downloading ${total ? (total / 1048576).toFixed(0) + "MB" : "the recording"}…`);
    progress(job.recordingId, { stage: "download", pct: 0, detail: total ? `${(total / 1048576).toFixed(0)}MB` : "" });
    await pipeline(Readable.fromWeb(res.body as never), meter, createWriteStream(source));
    console.log(`[${job.recordingId}] downloaded in ${Math.round((Date.now() - started) / 1000)}s`);
    await toSdr(source, job);
    await fitTo1080(source, job);
    // Saved with no length (the browser's check timed out on the upload): the
    // moment picker was being told the episode was 0 seconds long.
    if (!(job.durationSec > 0)) {
      const d = Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", source]).catch(() => "")).trim());
      if (d > 0) {
        job.durationSec = d;
        console.log(`[${job.recordingId}] it's ${Math.round(d)}s long (saved without a length)`);
        await api("POST", `/api/agent/clip-jobs/${job.recordingId}/duration`, { durationSec: d }).catch(() => {});
      }
    }

    let lines = job.transcript;
    const live = transcriptCovers(lines, job.durationSec);
    progress(job.recordingId, { stage: "transcript", pct: live ? 100 : 10, transcriptSource: live ? "live" : "reading it now" });
    if (live) {
      console.log(`[${job.recordingId}] using the live transcript (${lines.length} lines)`);
    } else if (process.env.ELEVENLABS_API_KEY) {
      console.log(`[${job.recordingId}] no live transcript — reading it with Scribe`);
      lines = await transcribeWithScribe(source, dir).catch(async (err) => {
        console.warn(`[${job.recordingId}] Scribe failed: ${err.message} — falling back`);
        if (process.env.DEEPGRAM_API_KEY) return transcribeWithDeepgram(source, dir).catch(() => job.transcript);
        return transcribeLocally(source, dir).catch(() => job.transcript);
      });
    } else if (process.env.DEEPGRAM_API_KEY) {
      console.log(`[${job.recordingId}] no live transcript — reading it with Deepgram`);
      lines = await transcribeWithDeepgram(source, dir).catch(async (err) => {
        console.warn(`[${job.recordingId}] Deepgram failed: ${err.message} — trying whisper`);
        return transcribeLocally(source, dir).catch(() => job.transcript);
      });
    } else {
      console.log(`[${job.recordingId}] no live transcript and no Deepgram key — transcribing here`);
      lines = await transcribeLocally(source, dir).catch((err) => {
        console.warn(`[${job.recordingId}] local transcription failed: ${err.message}`);
        return job.transcript;
      });
    }
    // An empty transcript on a recording that has speech in it is a failed
    // transcription, not a silent recording (7 Oct: Frank's segment came back
    // empty, read as silent, and got four evenly spaced slices with a centre
    // crop). Try every engine we have before believing it, and if none can
    // read it, stop with an error rather than make bad clips.
    if (!live && lines.length === 0 && (await hasSpeech(source))) {
      console.warn(`[${job.recordingId}] the transcript came back empty but there's speech: trying the other engines`);
      const engines: [string, () => Promise<Line[]>][] = [
        ...(process.env.ELEVENLABS_API_KEY ? [["Scribe", () => transcribeWithScribe(source, dir)] as [string, () => Promise<Line[]>]] : []),
        ...(process.env.DEEPGRAM_API_KEY ? [["Deepgram", () => transcribeWithDeepgram(source, dir)] as [string, () => Promise<Line[]>]] : []),
        ["whisper", () => transcribeLocally(source, dir)],
      ];
      const why: string[] = [];
      for (const [name, go] of engines) {
        try {
          lines = await go();
          if (lines.length) { console.log(`[${job.recordingId}] ${name} read it (${lines.length} lines)`); break; }
          why.push(`${name}: no words`);
        } catch (err) {
          console.warn(`[${job.recordingId}] ${name} failed: ${(err as Error).message}`);
          why.push(`${name}: ${(err as Error).message.replace(/\s+/g, " ").slice(0, 140)}`);
        }
      }
      if (!lines.length) throw new Error(`Couldn't transcribe the speech, so no clips were made. ${why.join(" | ")}`.slice(0, 600));
    }
    // Spelled the show's way (its spelling list): the moments, titles and .srt all read these lines.
    lines = fixLinesIn(lines, job.fixes);
    // Keep what we transcribed, so Generate more and Suggest edits needn't transcribe it again.
    if (!live && lines.length) {
      api("POST", `/api/agent/clip-jobs/${job.recordingId}/transcript`, { lines }).catch((err) => console.warn(`[${job.recordingId}] couldn't keep the transcript: ${(err as Error).message}`));
    }
    // Nothing said (a demo over music, a silent screen share): clips by the clock; music can go on after.
    const silent = lines.length === 0;
    let musicFile = "";
    if (job.music) {
      musicFile = path.join(dir, "music.mp3");
      const got = await fetch(job.music.url);
      if (!got.ok) throw new Error(`couldn't fetch the music: ${got.status}`);
      await fs.writeFile(musicFile, new Uint8Array(await got.arrayBuffer()));
      console.log(`[${job.recordingId}] music: ${job.music.name}`);
    }
    console.log(`[${job.recordingId}] ${silent ? "no talking — clips by the clock, with music" : `${lines.length} lines of transcript`}`);
    const words = lines.reduce((n, l) => n + l.text.split(/\s+/).filter(Boolean).length, 0);
    progress(job.recordingId, { stage: "moments", pct: 0, words, transcriptSource: live ? "live" : "transcribed after" });

    // The longest remaining silence in the job: one Opus call over the whole
    // transcript. Three separate runs have been killed during a quiet stretch
    // that was the worker working, so every stage that takes real time says so
    // before it starts rather than after it finishes.
    // Two minutes or less: the whole video is the clip, cleaned first (ums,
    // false starts and long pauses out), captioned, in all three shapes.
    const short = !silent && !job.options?.more && job.durationSec > 0 && job.durationSec <= Number(process.env.SHORT_VIDEO_SEC || 120);
    let cleanedAlready = false;
    let wholeEnd = Math.floor(job.durationSec);
    if (short) {
      console.log(`[${job.recordingId}] short video — cleaning it, then one clip of the whole thing`);
      const cleanFile = path.join(dir, "whole-clean.mp4");
      const keeps = await cleanEpisode(job, source, dir, cleanFile);
      cleanedAlready = true;
      if (keeps && (await fs.stat(cleanFile).then(() => true, () => false))) {
        await useClean(source, cleanFile);
        lines = lines.map((l) => ({ ...l, startSec: intoClean(l.startSec, keeps), endSec: intoClean(l.endSec, keeps) })).filter((l) => l.endSec > l.startSec);
        const d = Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", source]).catch(() => "")).trim());
        if (d > 0) wholeEnd = Math.floor(d * 100) / 100;
      }
    }
    console.log(`[${job.recordingId}] choosing moments…`);
    // Carrying on after a stop: the same moments, so the clips already made still count.
    const resumed = job.resume?.moments?.length ? job.resume.moments : null;
    const moments = resumed
      ? resumed
      : silent
        ? silentMoments(job)
        : short
          ? [{ title: (job.title || job.show || "Clip").slice(0, 60), caption: "", reason: "the whole video, cleaned", startSec: 0, endSec: wholeEnd }]
          : await pickMoments(job, lines);
    const done = new Set(job.resume?.done ?? []);
    const isDone = (m: Moment) => done.has(`${m.startSec}-${m.endSec}`);
    console.log(`[${job.recordingId}] ${resumed ? `carrying on: ${moments.filter(isDone).length} of ${moments.length} already made` : `picked ${moments.length}`}`);
    if (!resumed) await api("POST", `/api/agent/clip-jobs/${job.recordingId}/plan`, { moments }).catch(() => {});
    progress(job.recordingId, { stage: "render", pct: (moments.filter(isDone).length / Math.max(1, moments.length)) * 100, moments: moments.map((m) => ({ title: m.title, startSec: m.startSec, endSec: m.endSec })), finished: moments.filter(isDone).length });
    if (moments.length === 0) {
      console.log(`[${job.recordingId}] nothing stood alone — no clips`);
      await api("POST", `/api/agent/clip-jobs/${job.recordingId}/done`, { clips: [] });
      return;
    }

    // Two clips at a time: most of a clip is waiting on Creatomate, not this machine.
    const out: Record<string, unknown>[] = new Array(moments.length);
    let finishedN = moments.filter(isDone).length;
    /** The check of each clip that's in (agent/clipCheck.ts). Off for nearly everyone: then it's one question to the site. */
    const checks: (() => Promise<void>)[] = [];
    const cutOne = async (i: number, m: Moment) => {
      const stem = `${job.recordingId}-${i + 1}`;
      const within = lines.filter((l) => l.endSec > m.startSec && l.startSec < m.endSec);

      const bandFile = path.join(dir, `${stem}-band.png`);
      await fs.writeFile(bandFile, await titleBand(m.title, 1080, 220, job.show.toUpperCase()));

      const wide = path.join(dir, `${stem}-wide.mp4`);
      const vertical = path.join(dir, `${stem}-vertical.mp4`);
      const square = path.join(dir, `${stem}-square.mp4`);
      const subs = path.join(dir, `${stem}.srt`);

      // Written before the renders, not after: they burn it in now, so a
      // sidecar that does not exist yet is three clips with no words on them.
      await fs.writeFile(subs, srt(within, m.startSec));

      // Measured per moment rather than once per file. A layout can change
      // mid-episode — a solo intro becoming a two-shot — and one cropdetect
      // call is cheaper than getting the framing wrong for the rest of it.
      console.log(`[${job.recordingId}] rendering ${i + 1}/${moments.length} — ${m.title}`);
      const opts = job.options ?? { formats: ["vertical", "square", "wide"] as Shape[], captions: "animated" as const };
      const want = new Set(opts.formats);
      const tall = want.has("vertical") || want.has("square");
      // No talking: no one to follow, so the frame holds still.
      const geo = await framingFor(job, source, m, within, dir, !tall || silent ? "none" : opts.captions === "animated" ? "shots" : "one");
      if (want.has("wide") && !silent) await wideHeads(geo, source, m, dir, tall);
      const seen = tall && !silent && opts.captions === "animated" ? await cameras(geo, source, m, dir, { recordingId: job.recordingId }, 0, within.map((l) => l.text).join(" ")) : null;

      // The same words go into all three, drawn per shape because the type is
      // sized against the canvas it lands on.
      const capDir = path.join(dir, stem);
      await fs.mkdir(capDir, { recursive: true });
      const step = (k: number, shape: string) =>
        progress(job.recordingId, { stage: "render", pct: ((i * 4 + k) / (moments.length * 4)) * 100, detail: `Clip ${i + 1} of ${moments.length} · ${shape}` });
      step(0, "all three shapes");
      // Only the shapes they asked for; Classic captions are ours, no Creatomate.
      const animated = !silent && opts.captions === "animated";
      const ours = !usesCreatomate();
      const made = animated && !ours ? await renderWithCreatomate(job, m, source, geo, { wide, vertical, square }, [...want]) : new Set<Shape>();
      // Whatever Creatomate didn't make, we make here, with the same
      // word-by-word captions (a straggling wide used to come back Classic).
      const todo = (["wide", "vertical", "square"] as const).filter((x) => want.has(x) && !made.has(x));
      const heard = animated && todo.length ? await momentWords(source, m, within, dir) : null, words = heard ? fixAllIn(heard, job.fixes) : undefined;
      const t0 = Date.now();
      // All at once: the ffmpeg slots decide how many actually run.
      await Promise.all(todo.map(async (x) => {
        const file = { wide, vertical, square }[x];
        const band = x === "wide" ? undefined : { file: bandFile, height: 220 };
        try {
          await render(source, file, m, x, band, geo, within, capDir, words);
        } catch (err) {
          if (!words) throw err;
          // A clip with Classic captions beats no clip.
          console.warn(`[${job.recordingId}] animated ${x} failed (${(err as Error).message.slice(0, 300)}); making it with Classic captions`);
          await render(source, file, m, x, band, geo, within, capDir);
        }
      }));
      if (todo.length) console.log(`[${job.recordingId}] rendered ${todo.join(", ")} here in ${Math.round((Date.now() - t0) / 1000)}s`);
      if (musicFile) {
        for (const [shape, file] of [["wide", wide], ["vertical", vertical], ["square", square]] as const) {
          if (want.has(shape)) await mixMusic(file, musicFile, !silent);
        }
      }
      step(3, "uploading");

      out[i] = ({
        title: m.title,
        caption: m.caption,
        reason: m.reason,
        startSec: m.startSec,
        endSec: m.endSec,
        ...(typeof m.markSec === "number" ? { markSec: Math.round(m.markSec) } : {}),
        transcript: within.map((l) => l.text).join(" ").slice(0, 8000),
        url: want.has("wide") ? await uploadFile(wide, "video/mp4") : "",
        verticalUrl: want.has("vertical") ? await uploadFile(vertical, "video/mp4") : "",
        squareUrl: want.has("square") ? await uploadFile(square, "video/mp4") : "",
        subtitlesUrl: await uploadFile(subs, "text/plain"),
      });
      console.log(`[${job.recordingId}] ${i + 1}/${moments.length} — ${m.title}`);
      // On the podcaster's screen now, not when the last clip is done.
      await api("POST", `/api/agent/clip-jobs/${job.recordingId}/clip`, { clip: out[i] }).catch((err) => console.warn(`[${job.recordingId}] couldn't send clip ${i + 1} early (${(err as Error).message}); it goes with the rest`));
      if (tall) await tellFraming({ recordingId: job.recordingId, startSec: m.startSec, endSec: m.endSec }, geo, source, m);
      await tellCameras({ recordingId: job.recordingId, startSec: m.startSec, endSec: m.endSec }, seen);
      if (heard && !guessed.has(heard)) await keepHeard({ recordingId: job.recordingId, startSec: m.startSec, endSec: m.endSec }, toSave(heard, m.startSec, m.endSec));
      // Not waited for: the thumbnail comes a little after the clip.
      void askForThumb(api, { recordingId: job.recordingId, startSec: m.startSec, endSec: m.endSec });
      if (words && todo.length === want.size) checks.push(() => checkClip(api, run, { recordingId: job.recordingId, startSec: m.startSec, endSec: m.endSec }, kitFor(source, m, [...want], { wide, vertical, square }, dir, geo, undefined, async (x, f, g, s, own) => {
        await render(source, f, m, x, x === "wide" ? undefined : { file: bandFile, height: 220 }, g as typeof geo, within, own, words, s);
        if (musicFile) await mixMusic(f, musicFile, !silent);
      }), { until: Date.now() + 10 * 60_000 }));
      finishedN++;
      progress(job.recordingId, { stage: "render", pct: (finishedN / moments.length) * 100, finished: finishedN, detail: `${finishedN} of ${moments.length} ready` });
    };
    let nextClip = 0;
    await Promise.all(Array.from({ length: Math.min(Number(process.env.CLIP_PARALLEL || 2), moments.length) }, async () => {
      for (let i = nextClip++; i < moments.length; i = nextClip++) if (!isDone(moments[i])) await cutOne(i, moments[i]);
    }));
    progress(job.recordingId, { stage: "upload", pct: 100 });

    // Each clip went up as it finished; these fill in any that didn't make it then.
    await api("POST", `/api/agent/clip-jobs/${job.recordingId}/done`, { clips: out.filter(Boolean), streamed: true });
    console.log(`[${job.recordingId}] done — ${out.length} clips`);

    // The clips are out; the clean episode follows. It's no longer this
    // job's claim — a shutdown now mustn't requeue clips that are finished.
    holding.delete(job.recordingId);
    const looking = Promise.all(checks.map((check) => check()));
    // A clean episode is cutting ums and dead air out of talk; with no talk there's nothing to cut.
    // "Generate more" is clips only: the clean episode is already made.
    if (!silent && !job.options?.more && !cleanedAlready) await cleanEpisode(job, source, dir);
    // They read the files in this folder. The clips have been on the podcaster's screen since they were made.
    await looking;
  } finally {
    releaseTmp();
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------

/**
 * The job this process is holding, so a shutdown can hand it back.
 *
 * Without this, Ctrl-C leaves the recording marked running with nobody on it,
 * and the only route back is the stale-claim timeout. Stopping the worker to
 * change something therefore cost ten minutes before it could try again —
 * which it did, three times in one afternoon, each time looking like the
 * queue was broken rather than like the last worker had been killed.
 */
const holding = new Set<number>();
/** Episode edits in hand: a redeploy mid-edit hands those back too. */
const editing = new Set<number>();
/** Clean episodes in hand: handed back too, so one cut off is made again, or marked failed, never left "running". */
const cleaning = new Set<number>();

/** Which machine this is, in its notes: "vps" on the Alex VPS (WORKER_NAME), "render" on Render. */
const WORKER = (process.env.WORKER_NAME || (process.env.RENDER ? "render" : os.hostname())).slice(0, 40);

/**
 * Jobs in hand right now, in a file beside the temporary work (/tmp/worker-busy). The VPS updater reads it from
 * outside the container and waits for 0 before it swaps in a new build (agent/vps/update.sh).
 */
let inHand = 0;
function markBusy(delta: number): void {
  inHand = Math.max(0, inHand + delta);
  try { writeFileSync(path.join(os.tmpdir(), "worker-busy"), `${inHand}\n`); } catch { /* nothing reads it on Render */ }
}

/** What the container's memory looked like, for the note left on the way out (cgroup v2). */
function memoryNote(): string {
  const gb = (n: number) => `${(n / 1e9).toFixed(1)}GB`;
  const read = (f: string) => { try { return readFileSync(f, "utf8").trim(); } catch { return ""; } };
  const cur = Number(read("/sys/fs/cgroup/memory.current")) || process.memoryUsage().rss;
  const peak = Number(read("/sys/fs/cgroup/memory.peak")) || 0;
  const oom = /oom_kill (\d+)/.exec(read("/sys/fs/cgroup/memory.events"))?.[1] ?? "?";
  return `memory ${gb(cur)}${peak ? `, peak ${gb(peak)}` : ""} of ${gb(memoryLimit())}, oom kills ${oom}, ffmpeg running ${ffmpegBusy}`;
}

async function release(why = "stopping"): Promise<void> {
  // Say why on the way out (8 Oct: restarts every five minutes, and no way to tell a redeploy from memory).
  await api("POST", "/api/agent/worker-note", { text: `${WORKER}: ${why} · holding ${[...holding].join(", ") || "nothing"} · ${memoryNote()}` }).catch(() => {});
  const ids = [...holding];
  const edits = [...editing];
  const cleans = [...cleaning];
  holding.clear();
  editing.clear();
  cleaning.clear();
  await Promise.all([
    ...ids.map(async (id) => {
      console.log(`\nhanding #${id} back to the queue…`);
      await api("POST", `/api/agent/clip-jobs/${id}/failed`, { requeue: true }).catch((err) =>
        console.error(`could not release #${id}: ${(err as Error).message} — it will be reclaimed in 10 minutes`),
      );
    }),
    // A restart for new code isn't the episode's fault; only a stall counts towards giving up on it.
    ...cleans.map((id) => api("POST", `/api/agent/clip-jobs/${id}/clean/stop`, { counted: why === "stalled" }).catch((err) =>
      console.error(`could not release #${id}'s clean episode: ${(err as Error).message} — it will be reclaimed in 15 minutes`),
    )),
    ...edits.map(async (id) => {
      console.log(`\nhanding #${id}'s edit back to the queue…`);
      await api("POST", `/api/agent/episode-edits/${id}/failed`, { requeue: true }).catch((err) =>
        console.error(`could not release #${id}'s edit: ${(err as Error).message} — it will be reclaimed in 30 minutes`),
      );
    }),
  ]);
}

// SIGHUP included: closing a terminal window sends that, not SIGINT, and a
// worker killed by a closed window stranded its job exactly as a Ctrl-C used
// to — which is the more likely way to lose one, since nobody thinks of
// closing a window as killing something.
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(sig, () => {
    void release(sig).finally(() => process.exit(0));
  });
}

async function tick(quick = false): Promise<boolean> {
  const { job } = await api<{ job: Job | null }>("POST", "/api/agent/clip-jobs/claim", quick
    ? { can: ["edit", "music"], quickOnly: true }
    : { can: ["edit", "episode-edit", "segment-cut", "episode-audio", "episode-bookends", "episode-voiced", "episode-stitch", "episode-segments", "radio-cut", "tracks", "media-check", "episode-copy", "episode-still", "episode-video", "living-squeeze", "transcript", "import", "music", "suggest", "layout"] });
  if (!job) return false;
  markBusy(1);
  try {
    return await work(job);
  } finally {
    markBusy(-1);
  }
}

async function work(job: Job): Promise<boolean> {
  // An edit is one clip, not the recording: a shutdown mid-edit leaves it to
  // the 15-minute reclaim rather than requeuing the whole episode.
  const clipJob = !(job.clipEdit || job.episodeEdit || job.segmentCut || job.episodeAudio || job.radioCut || job.episodeBookends || job.episodeVoiced || job.episodeStitch || job.episodeStill || job.episodeVideo || job.transcriptJob || job.importFrom || job.musicMix || job.suggestEdits || job.layoutProbe || job.mediaCheck || job.tracks);
  if (clipJob) holding.add(job.recordingId);
  if (job.episodeEdit) editing.add(job.recordingId);
  // "Still on it", every minute: a long quiet stretch (waiting on Creatomate)
  // must not look like a dead worker, or another lane claims the same job.
  if (clipJob) lastProgress.set(job.recordingId, Date.now());
  const beat = clipJob ? setInterval(() => {
    // Frozen: hand every held job back and exit, and Render starts a fresh worker.
    if (Date.now() - (lastProgress.get(job.recordingId) ?? Date.now()) > STALL_MS) {
      console.error(`[${job.recordingId}] no progress for ${Math.round(STALL_MS / 60_000)} minutes — handing jobs back and restarting`);
      void release("stalled").finally(() => process.exit(1));
      return;
    }
    api("POST", `/api/agent/clip-jobs/${job.recordingId}/heartbeat`).catch(() => {});
  }, 60_000) : undefined;
  try {
    await handle(job);
    clearInterval(beat);
    holding.delete(job.recordingId);
    editing.delete(job.recordingId);
    lastProgress.delete(job.recordingId);
  } catch (err) {
    lastProgress.delete(job.recordingId);
    clearInterval(beat);
    holding.delete(job.recordingId);
    editing.delete(job.recordingId);
    const message = (err as Error).message ?? String(err);
    console.error(`[${job.recordingId}] failed: ${message}`);
    await api("POST", `/api/agent/clip-jobs/${job.recordingId}/failed`, { error: message }).catch(() => {});
  }
  return true;
}

async function main(): Promise<void> {
  requireToken();
  // Leftovers from a worker that was killed mid-job fill the disk, and a full
  // disk stalls every render after it.
  for (const f of await fs.readdir(os.tmpdir()).catch(() => [] as string[])) {
    if (/^(clip|clean|edit|suggest|epedit|import|music|epaudio|living|epstill|tr|segment|mediacheck|tracks|thumbs)-/.test(f)) await fs.rm(path.join(os.tmpdir(), f), { recursive: true, force: true }).catch(() => {});
  }
  console.log(`Clipper watching ${API_BASE}, every ${Math.round(POLL_MS / 1000)}s`);
  if (!process.env.ANTHROPIC_API_KEY) {
    console.warn("No ANTHROPIC_API_KEY — falling back to speech density, which picks worse moments.");
  }
  const shape = `${LANES} jobs at a time, ${FFMPEG_SLOTS} ffmpeg at a time (${cpuLimit()} CPU, ${(memoryLimit() / 1e9).toFixed(1)}GB, ${(TMP_BUDGET / 1e9).toFixed(1)}GB temporary disk)`;
  console.log(`${shape} on ${WORKER}`);
  markBusy(0);
  // Say where it started, so worker_notes shows which machine is taking the jobs.
  await api("POST", "/api/agent/worker-note", { text: `${WORKER}: started · ${shape}` }).catch(() => {});
  // Each lane claims its own jobs (claims are atomic on the server), so a long
  // episode in one lane doesn't hold up a short one behind it.
  const lane = async (n: number) => {
    await new Promise((r) => setTimeout(r, n * 1500));
    for (;;) {
      try {
        // Keep going while there is a queue; a marathon ends with 48 of these
        // waiting and nobody wants the last one thirty minutes after the rest.
        while (await tick());
      } catch (err) {
        console.error("poll failed:", (err as Error).message);
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  };
  // Plus a quick lane: text edits and music only, so a minute's job someone is watching never waits behind a long one.
  const quickLane = async () => {
    for (;;) {
      try {
        while (await quickWork.run(true, () => tick(true)));
      } catch (err) {
        console.error("quick poll failed:", (err as Error).message);
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  };
  // The Glimpse pilot: idle unless an admin turns it on (server/glimpse.ts).
  // Radio's spoken clips: idle unless an admin armed a remake (server/radioVoice.ts).
  // The thumbnail we pick for a clip, after the clip is in (agent/clipThumbs.ts).
  // How silent each recording is, for the Library banner: only while no job is in hand (agent/levels.ts).
  await Promise.all([...Array.from({ length: LANES }, (_, i) => lane(i)), quickLane(), glimpseLane(api, run), radioVoiceLane(api, run), levelLane(api, run, () => inHand), thumbLane(api, run), guestStillLane(api, run), checkLane(api, run, (job, started) => handleEdit(job as Job, started))]);
}

// Importing this file to test a piece of it must not start the loop.
const invokedDirectly = process.argv[1] && /clipper\.(ts|js)$/.test(process.argv[1]);
if (invokedDirectly) void main();
