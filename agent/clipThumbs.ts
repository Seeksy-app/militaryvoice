// The thumbnail we pick for a clip (Andrew, 23 Dec 2026: "we need to get MUCH better at choosing a good thumbnail. Most … had his
// eyes closed. OR cut off"). A lane of its own beside the job lanes: a clip never waits for it, and nothing that goes wrong here
// touches the clip. For each person Claude looks at sixteen sharp, still moments of the RECORDING (no captions over a face), close
// up, and says which have open eyes, nothing over the face and the whole head. Then all three shapes are drawn from those moments
// with the clip's framing and title.
// Off unless the server says so (job.faces; PM, 23 Dec: until a lawyer has looked): the face finder (agent/faces.ts) measures eyes,
// mouth and which way they face every half second first, and its eight best go to Claude. Off, it isn't even loaded, and nothing
// about a face is in what we save or log.
// The server's half is server/clipThumbs.ts.
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import { titleBand, BAND_H } from "./clipBand.js";
import { fillFilter, layersFor, maskOf, outside } from "./fillFrame.js";
import { findThree, panelsFor, sameThree, setThree, threeFor, findPair, type FrameSet, halvesFor, movesIn, pictureIn, samePair, setCrop, setHalves, type Box } from "./pairFrame.js";
import { clearOfTag, cutsTag, tightTag } from "./nameTag.js";
import { textPath } from "../server/textPath.js";
import { faceFinder, headOf, type Face, type FaceFinder } from "./faces.js";

type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;
export type Run = (cmd: string, args: string[]) => Promise<string>;
type Shape = "vertical" | "square" | "wide";
type Part = { x: number; y: number; w: number; h: number };
/** What the server sends. people, auto, set: shared/clipFraming.ts, as fractions of the recording. */
export type ThumbJob = {
  clipId: number; /** Ours until somebody asks again: sent back with the result. */ claim: string; look: string; url: string; startSec: number; endSec: number; shapes: Shape[]; title: string; subtitle: string;
  view: "all" | "both" | "speaker" | null; /** Which two, of three people. */ pair?: [number, number]; /** Only when the vertical and the square don't show the same people. */ views?: { vertical?: "all" | "both" | "speaker"; square?: "all" | "both" | "speaker" }; /** The whole picture on purpose ("side by side"): nobody is framed. */ whole?: boolean;
  people: Part[] | null; cuts: boolean | null;
  /** Measure faces (agent/faces.ts). Never without this. */ faces?: boolean;
  auto: { vertical?: FrameSet; square?: FrameSet }; set: { vertical?: FrameSet; square?: FrameSet };
  /** Thumbnails they made themselves, of the clip before this edit: to draw again. at: seconds from the clip's start as it is now. key: which one it was. */
  redo?: { shape: Shape; at: number[]; frames: FrameSet | null; key: string }[];
};
/** split: where two people meet, as the page reads it (client/src/lib/clipPoster.ts). */
export type ThumbPicture = { shape: Shape; jpg: Buffer; at: number[]; top: number; split: { axis: "x" | "y"; at: number } | null; /** Three people: where each one's part is, [x, y, w, h] as fractions. */ parts?: [number, number, number, number][] };
export type ThumbResult = { pictures: ThumbPicture[]; redone: ThumbPicture[]; costUsd: number; asks: number; note: string };

const SIZE: Record<Shape, [number, number]> = { vertical: [1080, 1920], square: [1080, 1080], wide: [1920, 1080] };
const LOOKS = 16, MEASURED = 8;
/** A face narrower than this, in the recording's pixels: the eyes can't be measured (blinks and open eyes read the same at 31, apart at 47). */
const SMALL_FACE = 44;
/** Eyes need the better one; finding where somebody sits doesn't, and costs a twentieth. */
const MODEL = (tool: string) => (tool !== "thumbnail_picks" ? "claude-haiku-5-5" : process.env.THUMB_MODEL || "claude-sonnet-5-6");
/** The model our other looks use, asked the way they ask, for when the newer one refuses. */
const BACKUP = "claude-sonnet-5";
/** Dollars per million tokens in and out (the pricing page, 23 Dec 2026): Sonnet, else Haiku 5.5. */
export const priceOf = (model: string) => (model.includes("haiku") ? { in: 0.1, out: 0.5 } : { in: 2, out: 10 });
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, v));
const mid = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

// ---------------------------------------------------------------------------
// The sums, on their own so they can be tested without a video
// ---------------------------------------------------------------------------

/** How sharp a grey patch is, how much it moved since the last one, and how light it is. */
export function patchScore(a: Uint8Array, was: Uint8Array | null, w: number, h: number): { sharp: number; moved: number; light: number } {
  let n = 0, sum = 0, sq = 0, moved = 0, light = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, l = 4 * a[i] - a[i - 1] - a[i + 1] - a[i - w] - a[i + w];
    n++; sum += l; sq += l * l; light += a[i];
    if (was) moved += Math.abs(a[i] - was[i]);
  }
  return n ? { sharp: sq / n - (sum / n) ** 2, moved: moved / n, light: light / n } : { sharp: 0, moved: 0, light: 0 };
}

/**
 * Which moments to show the judge: the clip in `n` equal parts, and the sharpest, stillest one of each, so they're never all
 * of the same second. skip: already looked at. Then it's any clear one, as far as can be from those: the sharpest of each part were
 * all shut, and what is beside them most likely is too.
 */
export function pickMoments(scores: { sharp: number; moved: number; light: number }[], n = LOOKS, skip = new Set<number>()): number[] {
  const open = scores.map((s, i) => ({ ...s, i })).filter((s) => !skip.has(s.i) && s.light > 10);
  if (open.length <= n) return open.map((s) => s.i);
  const top = [...open].sort((a, b) => b.sharp - a.sharp)[Math.floor(open.length * 0.1)].sharp || 1;
  const worth = (s: (typeof open)[number]) => Math.min(1, s.sharp / top) - Math.min(1, s.moved / 24) * 0.5;
  if (!skip.size) return Array.from({ length: n }, (_, k) => open.slice(Math.floor((k * open.length) / n), Math.floor(((k + 1) * open.length) / n)).sort((a, b) => worth(b) - worth(a))[0].i);
  const near = open.map((s) => ({ i: s.i, clear: worth(s) > 0.5 ? 1 : 0, far: Math.min(...Array.from(skip, (k) => Math.abs(k - s.i))) })), out: number[] = [];
  while (out.length < n) {
    const next = near.reduce((a, b) => (b.clear * b.far > a.clear * a.far || (b.clear * b.far === a.clear * a.far && b.far > a.far) ? b : a));
    out.push(next.i);
    for (const s of near) s.far = Math.min(s.far, Math.abs(s.i - next.i));
  }
  return out.sort((a, b) => a - b);
}

type Reading = { blink: number; lips: number; yaw: number; smile?: number; frown?: number };
/**
 * How good each measured moment is, and which have the eyes shut. Someone's own eyes are the measure: narrow ones, or looking down at
 * notes, read as half shut all the way through, so it's how far from their usual that counts. null: no face there.
 */
export function rankFaces(faces: (Reading | null)[], scores: { sharp: number; moved: number }[]): ({ worth: number; shut: boolean } | null)[] {
  const sorted = (v: number[]) => [...v].sort((a, b) => a - b), seen = faces.filter((f) => !!f) as Reading[];
  if (!seen.length) return faces.map(() => null);
  const usual = sorted(seen.map((f) => f.blink))[Math.floor(seen.length * 0.25)], top = sorted(scores.filter((_, i) => faces[i]).map((s) => s.sharp))[Math.floor(seen.length * 0.9)] || 1;
  return faces.map((f, i) => f && {
    shut: f.blink > Math.max(0.42, usual + 0.2) || f.blink > 0.75,
    // Eyes first; then turned away, mid-word, soft or moving, and a smile before a frown.
    worth: -Math.max(0, f.blink - usual) * 6 - f.blink - Math.max(0, Math.abs(f.yaw) - 12) / 30 - Math.max(0, f.lips - 0.03) * 8 + Math.min(1, scores[i].sharp / top) * 0.6 - Math.min(1, scores[i].moved / 24) * 0.4 + (f.smile ?? 0) * 0.5 - (f.frown ?? 0) * 0.8,
  });
}
/** The best measured moments, never neighbours: eight of one good second are one picture. In the order of the clip. */
export function bestMoments(ranked: ({ worth: number; shut: boolean } | null)[], n = MEASURED, skip = new Set<number>()): number[] {
  const left = ranked.map((x, i) => ({ i, x })).filter((e) => e.x && !e.x.shut && !skip.has(e.i)).sort((a, b) => b.x!.worth - a.x!.worth).map((e) => e.i), out: number[] = [];
  for (let gap = Math.max(1, Math.floor(ranked.length / (n * 3))); gap >= 1 && out.length < n; gap = Math.floor(gap / 2)) for (const i of left) if (out.length < n && !out.includes(i) && [...out, ...Array.from(skip)].every((k) => Math.abs(k - i) >= gap)) out.push(i);
  return out.sort((a, b) => a - b);
}

/** What the judge said of one numbered picture. head: a box in that picture, as fractions. */
export type Verdict = { n: number; eyes: "open" | "half" | "closed"; looking: "camera" | "away" | "down"; mouth: "relaxed" | "smiling" | "talking"; /** Missing: as calm. */ look?: "warm" | "calm" | "tense"; covered: boolean; whole_head: boolean; sharp: boolean; x: number; y: number; w: number; h: number };
export function verdictsOf(v: unknown, count: number): Verdict[] {
  const list = (v as { picks?: unknown } | null)?.picks;
  if (!Array.isArray(list)) return [];
  const seen = new Set<number>();
  return (list as Verdict[]).filter((p) => {
    const ok = p && Number.isInteger(p.n) && p.n >= 1 && p.n <= count && !seen.has(p.n) && [p.x, p.y, p.w, p.h].every((k) => typeof k === "number" && k >= 0 && k <= 1) && p.w > 0.05 && p.h > 0.05;
    if (ok) seen.add(p.n);
    return ok;
  });
}
/** Good enough to stop looking. */
export const isGood = (v: Verdict) => v.eyes === "open" && !v.covered && v.whole_head && v.sharp && v.looking === "camera" && v.mouth !== "talking";
/** Never a thumbnail: worse than the frame the page shows without one. */
export const isBad = (v: Verdict) => v.eyes === "closed" || v.covered;
/**
 * The best of what was seen. Two as good as each other: a warm or calm face before a frown or raised brows. The judge's own order only
 * settles what's still a tie, so one slip in it can't put shut eyes first. Nothing between two of them but that order, and one clearly
 * sharper when measured: the sharper one.
 */
export function bestOf<T extends { v: Verdict; order: number; /** How much fine detail their face has: see detailOf. */ detail?: number }>(all: T[]): T | null {
  const worth = ({ v, order }: T) => (v.eyes === "open" ? 0 : v.eyes === "half" ? -40 : -200) - (v.covered ? 200 : 0) - (v.whole_head ? 0 : 60) - (v.looking === "camera" ? 0 : v.looking === "away" ? 12 : 25) - (v.mouth === "talking" ? 10 : 0) - (v.look === "tense" ? 9 : 0) - (v.sharp ? 0 : 20) - order;
  const best = [...all].filter((x) => !isBad(x.v)).sort((a, b) => worth(b) - worth(a))[0] ?? null;
  if (!best?.detail) return best;
  const level = (x: T) => worth(x) + x.order, sharper = all.filter((x) => !isBad(x.v) && level(x) === level(best) && (x.detail ?? 0) > best.detail! * SHARPER).sort((a, b) => b.detail! - a.detail!)[0];
  return sharper ?? best;
}
/** Half as much detail again: enough to see. A head caught moving has a third of what the same head has when it's still. */
const SHARPER = 1.5;
/** How much fine detail a small gray picture has: how far each dot is from the ones round it. A head that's moving has little. */
export function detailOf(d: Uint8Array, w: number, h: number): number {
  let sum = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, v = 4 * d[i] - d[i - 1] - d[i + 1] - d[i - w] - d[i + w]; sum += v * v; n++; }
  return n ? sum / n : 0;
}

/** The head with the air it needs: some above the hair, a little at the sides and under the chin. Never past the picture's edge. air: how much of it. */
export function withAir(head: Box, room: Box, air = 1, sides = air): Box {
  const x = Math.max(room.x, head.x - head.w * 0.1 * sides), y = Math.max(room.y, head.y - head.h * 0.18 * air);
  return { x, y, w: Math.min(room.x + room.w, head.x + head.w * (1 + 0.1 * sides)) - x, h: Math.min(room.y + room.h, head.y + head.h * (1 + 0.08 * air)) - y };
}
const AIR = [[1, 1], [0.6, 0.6], [0.25, 0.25], [0.25, -1.2]];
/**
 * The cut, with the whole head in it: moved over if that's enough, else further out, with less air when a full share doesn't
 * fit, and last with the outer eighth of long hair let go at the sides: never the top or the chin. null: no cut of this
 * proportion holds that (allOfHead has it then).
 */
export function keepHead(cut: Box, head: Box, room: Box, aspect: number): Box | null {
  for (const [air, sides] of AIR) {
    const need = withAir(head, room, air, sides);
    let { w, h } = cut;
    if (need.w > w || need.h > h) { h = Math.max(need.h, need.w / aspect) * 1.01; w = h * aspect; }
    if (w > room.w + 1 || h > room.h + 1) continue;
    w = Math.min(w, room.w); h = Math.min(h, room.h);
    // Only as far as it takes: the framing is theirs, or the clip's.
    const cx = mid(cut).x, cy = mid(cut).y, grown = h > cut.h + 1;
    const x = clamp(cx - w / 2, need.x + need.w - w, need.x), y = clamp(grown ? need.y - (h - need.h) * 0.4 : cy - h / 2, need.y + need.h - h, need.y);
    return { x: clamp(x, room.x, room.x + room.w - w), y: clamp(y, room.y, room.y + room.h - h), w, h };
  }
  return null;
}
/** The closest cut of any proportion that holds the head, to sit over a blurred copy of itself: thin bars rather than half a face. */
export function allOfHead(head: Box, room: Box, aspect: number): Box {
  const need = withAir(head, room, 0.6), w = Math.max(need.w, Math.min(room.w, room.h * aspect)), h = Math.max(need.h, Math.min(room.h, room.w / aspect));
  return { x: clamp(mid(need).x - w / 2, room.x, room.x + room.w - w), y: clamp(mid(need).y - h / 2, room.y, room.y + room.h - h), w, h };
}
/** One person with no framing of ours to go by: their head in the upper middle, shoulders in. */
export function frameHead(head: Box, room: Box, aspect: number, src: { w: number; h: number }): Box {
  const h = Math.max(head.h * 2.3, (head.w * 1.5) / aspect);
  return setCrop({ x: mid(head).x / src.w, y: (mid(head).y + h * 0.1) / src.h, h: h / src.h }, room, aspect, src);
}

// ---------------------------------------------------------------------------
// Looking and drawing
// ---------------------------------------------------------------------------

export type Shot = { file: string; t: number };
type Person = { room: Box; /** Where they sit, from the clip's own framing. */ frame: Box | null };
type Drawn = { shot: number; t: number };
type Pick = Drawn & { head: Box; v: Verdict };
const px = (p: Part, W: number, H: number): Box => ({ x: p.x * W, y: p.y * H, w: p.w * W, h: p.h * H });
export const whole = (b: Box, W: number, H: number) => { const left = clamp(Math.round(b.x), 0, W - 2), top = clamp(Math.round(b.y), 0, H - 2); return { left, top, width: clamp(Math.round(b.w), 2, W - left), height: clamp(Math.round(b.h), 2, H - top) }; };

export const TOOL = {
  name: "thumbnail_picks",
  description: "The best pictures for a thumbnail, best first, and what each one shows.",
  input_schema: {
    type: "object" as const,
    properties: {
      picks: {
        type: "array", description: "The 3 best pictures, best first.",
        items: {
          type: "object",
          properties: {
            n: { type: "integer", description: "The picture's number." },
            eyes: { type: "string", enum: ["open", "half", "closed"], description: "Look closely at each eye. closed: a blink, or looking down so far the eyes look shut. half: partly shut." },
            looking: { type: "string", enum: ["camera", "away", "down"], description: "camera: at or near the lens or the screen." },
            mouth: { type: "string", enum: ["relaxed", "smiling", "talking"], description: "talking: caught in the middle of a word." },
            look: { type: "string", enum: ["warm", "calm", "tense"], description: "warm: smiling, or relaxed and interested. calm: neither. tense: a frown, raised brows, a grimace." },
            covered: { type: "boolean", description: "A hand, a cup or anything else over part of the face. A microphone below the chin is fine." },
            whole_head: { type: "boolean", description: "All of the head is in the picture, hair to chin, nothing cut by an edge." },
            sharp: { type: "boolean", description: "The face is in focus, not blurred by moving." },
            x: { type: "number", description: "A tight box round the whole head, hair (or hat) to chin, ear to ear. Left edge, 0 to 1 of that one picture's square." },
            y: { type: "number", description: "Top edge (top of the hair), 0 to 1 of that picture's square." },
            w: { type: "number", description: "Width, 0 to 1." },
            h: { type: "number", description: "Height, 0 to 1." },
          },
          required: ["n", "eyes", "looking", "mouth", "look", "covered", "whole_head", "sharp", "x", "y", "w", "h"],
        },
      },
    },
    required: ["picks"],
  },
};
const FIND = {
  name: "heads",
  description: "Where the main person's head is in each numbered picture.",
  input_schema: {
    type: "object" as const,
    properties: {
      heads: {
        type: "array", description: "One for each picture with a person in it. Leave out a picture with nobody in it.",
        items: { type: "object", properties: { n: { type: "integer" }, x: { type: "number", description: "Left edge of a tight box round the head, hair to chin, 0 to 1 of that one picture's square." }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } }, required: ["n", "x", "y", "w", "h"] },
      },
    },
    required: ["heads"],
  },
};
export const ASK_PICK = (n: number) => `These are ${n} numbered moments of the same person in a podcast video, left to right, then down. Choose the 3 that would make the best thumbnail for their clip.
What matters, in this order: both eyes clearly open; nothing over the face; the whole head in the picture; the face sharp; looking at the camera; the mouth relaxed or smiling, not caught in the middle of a word; a warm or relaxed look before a frown, raised brows or a grimace.
Check the eyes in each picture before you choose. If fewer than 3 are any good, still give the 3 least bad and say honestly what each shows. Answer with the thumbnail_picks tool only.`;
const ASK_FIND = (n: number) => `These are ${n} numbered moments of one video, left to right, then down. In each, find the head of the main person: whoever is talking or, if you can't tell, whoever is largest. Answer with the heads tool only.`;

const TAGS = {
  name: "name_tags",
  description: "Where a name tag is drawn on each numbered picture.",
  input_schema: {
    type: "object" as const,
    properties: {
      tags: {
        type: "array", description: "One for each picture with a name tag on it. Empty when there is none.",
        items: { type: "object", properties: { n: { type: "integer" }, x: { type: "number", description: "Left edge of a tight box round all of the tag, its card and every line of its words, 0 to 1 of that one picture's square." }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } }, required: ["n", "x", "y", "w", "h"] },
      },
    },
    required: ["tags"],
  },
};
const ASK_TAGS = (n: number) => `${n === 1 ? "This is a picture" : `These are ${n} numbered pictures, left to right,`} from a podcast video. The studio may have drawn a name tag over the picture: the person's name, often with their show or title under it, on a small card or as plain words, mostly in a bottom corner. Find it in each picture. Writing on a shirt, a wall or a microphone is not a name tag. Answer with the name_tags tool only.`;

/** A question about one contact sheet. The tool's own answer, or null when it wouldn't. */
export type Ask = (sheet: Buffer, prompt: string, tool: typeof TOOL | typeof FIND | typeof TAGS) => Promise<{ input: unknown; costUsd: number }>;
export const askClaude: Ask = async (sheet, prompt, tool) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("no key to ask with");
  const client = new Anthropic({ apiKey: key, timeout: 60_000, maxRetries: 1 });
  const content = [{ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: sheet.toString("base64") } }, { type: "text" as const, text: prompt }];
  const messages = [{ role: "user" as const, content }];
  let costUsd = 0;
  const once = async (body: Record<string, unknown>) => {
    const res = await client.messages.create(body as unknown as Anthropic.MessageCreateParamsNonStreaming);
    const price = priceOf(String(body.model));
    costUsd += (res.usage.input_tokens * price.in + res.usage.output_tokens * price.out) / 1e6;
    const use = res.content.find((c) => c.type === "tool_use");
    return use?.type === "tool_use" ? use.input : null;
  };
  // Sonnet 5.6 always thinks first and can't be made to use a tool (its migration guide), so it's asked to, with little thinking.
  let input = await once({ model: MODEL(tool.name), max_tokens: 4000, output_config: { effort: "low" }, tools: [tool], tool_choice: { type: "auto" }, messages }).catch((err: Error) => { console.warn(`[thumbs] ${MODEL(tool.name)}: ${err.message.slice(0, 160)}`); return null; });
  if (!input) input = await once({ model: BACKUP, max_tokens: 1500, tools: [tool], tool_choice: { type: "tool", name: tool.name }, messages });
  return { input, costUsd };
};

/** Numbered squares, each a cut of one moment with nothing left out, so a box in a square can be put back into the recording. */
export async function sheetOf(shots: Shot[], cells: { shot: number; cut: Box }[], W: number, H: number, CELL = 336, COLS = 4): Promise<{ jpg: Buffer; back: (n: number, b: Part) => Box }> {
  const rows = Math.ceil(cells.length / COLS), at = cells.map(({ cut }) => { const k = Math.min(CELL / cut.w, CELL / cut.h); return { k, dx: (CELL - cut.w * k) / 2, dy: (CELL - cut.h * k) / 2 }; });
  const tiles = await Promise.all(cells.map(async ({ shot, cut }, i) => ({
    input: await sharp(shots[shot].file).extract(whole(cut, W, H)).resize(Math.max(1, Math.round(cut.w * at[i].k)), Math.max(1, Math.round(cut.h * at[i].k)), { fit: "fill" }).toBuffer(),
    left: Math.round((i % COLS) * CELL + at[i].dx), top: Math.round(Math.floor(i / COLS) * CELL + at[i].dy),
  })));
  // Outlines, not type: the worker's box has no fonts.
  const marks = cells.map((_, i) => { const x = (i % COLS) * CELL, y = Math.floor(i / COLS) * CELL; return `<rect x="${x}" y="${y}" width="46" height="36" fill="#000"/>${textPath(String(i + 1), { x: x + 23, y: y + 27, size: 26, weight: "heavy", fill: "#fff", anchor: "middle" })}<rect x="${x + 0.5}" y="${y + 0.5}" width="${CELL - 1}" height="${CELL - 1}" fill="none" stroke="#fff" stroke-width="2"/>`; }).join("");
  const jpg = await sharp({ create: { width: COLS * CELL, height: rows * CELL, channels: 3, background: "#444" } })
    .composite([...tiles, { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${COLS * CELL}" height="${rows * CELL}">${marks}</svg>`), left: 0, top: 0 }]).jpeg({ quality: 88 }).toBuffer();
  return { jpg, back: (n, b) => { const { cut } = cells[n - 1], { k, dx, dy } = at[n - 1]; return { x: cut.x + (b.x * CELL - dx) / k, y: cut.y + (b.y * CELL - dy) / k, w: (b.w * CELL) / k, h: (b.h * CELL) / k }; } };
}

/** Two people in the recording, for a clip made before the worker told us where they are: the same two boxes early and late, and both move. */
async function findTwo(shots: Shot[], W: number, H: number): Promise<[Box, Box] | null> {
  if (shots.length < 2) return null;
  const at = async (s: Shot) => { const { data, info } = await sharp(s.file).resize(480).removeAlpha().raw().toBuffer({ resolveWithObject: true }); const rgb = new Uint8Array(data); return { rgb, w: info.width, h: info.height, pair: findPair(rgb, info.width, info.height) }; };
  const [a, b] = await Promise.all([at(shots[Math.floor(shots.length * 0.15)]), at(shots[Math.floor(shots.length * 0.8)])]);
  if (!a.pair || !b.pair || !samePair(a.pair, b.pair, a.w)) return null;
  if (a.pair.edges && ![a.pair.first, a.pair.second].every((t) => movesIn(a.rgb, b.rgb, a.w, t))) return null;
  // A dark wall can pass for the bars beside an upright phone in one frame and not the other: the wider is their picture.
  const box = (k: "first" | "second"): Box => { const p = pictureIn(a.rgb, a.w, a.pair![k]), q = pictureIn(b.rgb, b.w, b.pair![k]), x = Math.min(p.x, q.x), y = Math.min(p.y, q.y); return px({ x: x / a.w, y: y / a.h, w: (Math.max(p.x + p.w, q.x + q.w) - x) / a.w, h: (Math.max(p.y + p.h, q.y + q.h) - y) / a.h }, W, H); };
  return [box("first"), box("second")];
}

/** Three people, the same way: early, in the middle and late, and all three move (a camera that's off doesn't). */
async function findAll(shots: Shot[], W: number, H: number): Promise<Box[] | null> {
  if (shots.length < 3) return null;
  const at = async (s: Shot) => { const { data, info } = await sharp(s.file).resize(480).removeAlpha().raw().toBuffer({ resolveWithObject: true }); const rgb = new Uint8Array(data); return { rgb, w: info.width, h: info.height, three: findThree(rgb, info.width, info.height) }; };
  const looks = [await at(shots[Math.floor(shots.length * 0.1)])], first = looks[0];
  if (!first.three) return null;
  looks.push(...await Promise.all([0.5, 0.9].map((k) => at(shots[Math.floor(shots.length * k)]))));
  if (!looks.every((l) => sameThree(first.three, l.three, l.w)) || !first.three.people.every((t) => looks.slice(1).some((l) => movesIn(first.rgb, l.rgb, l.w, t)))) return null;
  return first.three.people.map((t) => { const p = pictureIn(first.rgb, first.w, t); return px({ x: p.x / first.w, y: p.y / first.h, w: p.w / first.w, h: p.h / first.h }, W, H); });
}

/** Sharpness and movement of one person's part of every moment, read once at a small size. */
async function scoresFor(small: { data: Uint8Array; w: number; h: number }[], cut: Box, W: number): Promise<{ sharp: number; moved: number; light: number }[]> {
  const patch = (s: (typeof small)[number]) => {
    const k = s.w / W, x0 = clamp(Math.round(cut.x * k), 0, s.w - 3), y0 = clamp(Math.round(cut.y * k), 0, s.h - 3), w = clamp(Math.round(cut.w * k), 3, s.w - x0), h = clamp(Math.round(cut.h * k), 3, s.h - y0), a = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) a.set(s.data.subarray((y0 + y) * s.w + x0, (y0 + y) * s.w + x0 + w), y * w);
    return { a, w, h };
  };
  let was: Uint8Array | null = null;
  return small.map((s) => { const p = patch(s), r = patchScore(p.a, was, p.w, p.h); was = p.a; return r; });
}

/**
 * The pictures for one clip. Throws when nothing better than the video's own frame was found: then the clip stays as it is.
 * A vertical with one person and a square with both are two pieces of work: each as its own video has it.
 */
export async function makeThumbs(job: ThumbJob, run: Run, ask: Ask = askClaude, keep?: (name: string, jpg: Buffer) => void, finder: () => Promise<FaceFinder | null> = faceFinder): Promise<ThumbResult> {
  const { views, ...rest } = job;
  if (!views) return makeSame(rest, run, ask, keep, finder);
  const out: ThumbResult = { pictures: [], redone: [], costUsd: 0, asks: 0, note: "" }, notes: string[] = [];
  let err: unknown = null;
  // The wide shows everyone, so it goes with the shape that shows the most.
  for (const view of ["all", "both", "speaker"] as const) {
    const mine = (s: Shape) => (s === "wide" ? job.view : views[s] ?? job.view) === view, only = (b: ThumbJob["auto"]) => ({ ...(b.vertical && mine("vertical") ? { vertical: b.vertical } : {}), ...(b.square && mine("square") ? { square: b.square } : {}) });
    const part = { ...rest, view, shapes: job.shapes.filter(mine), redo: job.redo?.filter((r) => mine(r.shape)), auto: only(job.auto), set: only(job.set) };
    if (!part.shapes.length && !part.redo?.length) continue;
    try {
      const r = await makeSame(part, run, ask, keep && ((name, jpg) => keep(`${view}-${name}`, jpg)), finder);
      out.pictures.push(...r.pictures); out.redone.push(...r.redone); out.costUsd += r.costUsd; out.asks += r.asks; notes.push(r.note);
    } catch (e) { err ??= e; const x = e as { costUsd?: number; asks?: number }; out.costUsd += x.costUsd ?? 0; out.asks += x.asks ?? 0; notes.push(`${view}: ${(e as Error).message.slice(0, 120)}`); }
  }
  // One of the two is still worth having: the other keeps the video's own frame.
  if (!out.pictures.length && !out.redone.length) throw Object.assign((err ?? new Error("nothing to draw")) as Error, { costUsd: out.costUsd, asks: out.asks });
  return { ...out, note: notes.filter(Boolean).join(" | ") };
}
async function makeSame(job: ThumbJob, run: Run, ask: Ask = askClaude, keep?: (name: string, jpg: Buffer) => void, finder: () => Promise<FaceFinder | null> = faceFinder): Promise<ThumbResult> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `thumbs-${job.clipId}-`));
  let costUsd = 0, asks = 0;
  try {
    const len = job.endSec - job.startSec, from = Math.min(0.3, len / 10), every = Math.max(0.5, len / 150);
    // Every half second at full size. The picture that's judged is the picture that's drawn: no second trip that lands on a blink.
    const log = await run("ffmpeg", ["-hide_banner", "-y", "-ss", String(job.startSec + from), "-t", String(Math.max(0.5, len - 2 * from)), "-i", job.url, "-an", "-vf", `select='isnan(prev_selected_t)+gte(t-prev_selected_t,${every.toFixed(3)})',scale='min(1920,iw)':-2,showinfo`, "-fps_mode", "vfr", "-q:v", "2", path.join(dir, "f-%04d.jpg")]);
    const times = Array.from(log.matchAll(/pts_time:\s*([\d.]+)/g), (m) => Number(m[1]));
    const shots: Shot[] = (await fs.readdir(dir)).filter((f) => /^f-\d+\.jpg$/.test(f)).sort().map((f, i) => ({ file: path.join(dir, f), t: Math.round((from + (times[i] ?? i * every)) * 10) / 10 }));
    if (!shots.length) throw new Error("no pictures came out of the recording");
    const { width: W = 0, height: H = 0 } = await sharp(shots[0].file).metadata(), src = { w: W, h: H }, all: Box = { x: 0, y: 0, w: W, h: H };
    const small: { data: Uint8Array; w: number; h: number }[] = [];
    for (const s of shots) { const { data, info } = await sharp(s.file).resize(640).greyscale().raw().toBuffer({ resolveWithObject: true }); small.push({ data: new Uint8Array(data), w: info.width, h: info.height }); }

    // Who is in it, and where.
    const known = (job.people?.length === 2 || job.people?.length === 3) && !job.cuts ? job.people.map((p) => px(p, W, H)) : null;
    // rooms: everyone's own picture. group: who the vertical and the square show, when that's more than one person.
    const rooms: Box[] | null = known ?? (job.cuts ? null : await findAll(shots, W, H) ?? await findTwo(shots, W, H));
    const group = !rooms || job.view === "speaker" ? [] : rooms.length === 3 && job.view === "both" && job.pair ? job.pair : rooms.map((_, i) => i), both = group.length > 1;
    const frameOf = (i: number, n: number): Box | null => {
      if (job.cuts) return null;
      // One person: the one they framed themselves, before ours.
      for (const from of n === 1 ? [job.set, job.auto] : [job.auto]) for (const s of ["vertical", "square"] as const) { const f = from[s] ?? null; if (f?.length === n) return px({ x: f[i][0].x - f[i][0].h * H / W / 2, y: f[i][0].y - f[i][0].h / 2, w: f[i][0].h * H / W, h: f[i][0].h }, W, H); }
      return null;
    };
    const one = !both ? frameOf(0, 1) : null, theirs = rooms && one ? rooms.findIndex((r) => mid(one).x >= r.x && mid(one).x <= r.x + r.w && mid(one).y >= r.y && mid(one).y <= r.y + r.h) : -1;
    // The wide shows everyone whatever the others do, so then everyone is looked at.
    const looked = rooms && (job.shapes.includes("wide") || job.whole) ? rooms.map((_, i) => i) : group, members = group.map((i) => looked.indexOf(i));
    const people: Person[] = looked.length ? looked.map((i) => ({ room: rooms![i], frame: both ? (group.includes(i) ? frameOf(group.indexOf(i), group.length) : null) : i === theirs ? one : null })) : [{ room: theirs >= 0 ? rooms![theirs] : job.people?.length === 1 && !job.cuts ? px(job.people[0], W, H) : all, frame: one }];

    // Every moment measured, each person in their own picture: read once for both, one at a time, so the box keeps its other cores.
    const find = job.faces ? await finder() : null, measured: (Face | null)[][] = people.map(() => shots.map(() => null));
    if (find && job.shapes.length) for (const [k, s] of Array.from(shots.entries())) {
      const { data, info } = await sharp(s.file).removeAlpha().raw().toBuffer({ resolveWithObject: true }), img = { data: new Uint8Array(data.buffer, data.byteOffset, data.length), w: info.width, h: info.height };
      for (const [i, p] of Array.from(people.entries())) {
        const c = p.frame && mid(p.frame), all = await find.faces(img, p.room);
        // Someone behind them: the one the clip is framed on, else the largest.
        measured[i][k] = all.sort((a, b) => (c ? Math.hypot(mid(a.mesh).x - c.x, mid(a.mesh).y - c.y) - Math.hypot(mid(b.mesh).x - c.x, mid(b.mesh).y - c.y) : b.mesh.w - a.mesh.w))[0] ?? null;
      }
    }

    const look = async (p: Person, i: number): Promise<{ pick: Pick | null; seen: number; measured: boolean }> => {
      // A square round where they sit, never past their own picture.
      const area = (b: Box): Box => { const side = Math.max(b.w, b.h) * 1.08, w = Math.min(side, p.room.w), h = Math.min(side, p.room.h); return { x: clamp(mid(b).x - w / 2, p.room.x, p.room.x + p.room.w - w), y: clamp(mid(b).y - h / 2, p.room.y, p.room.y + p.room.h - h), w, h }; };
      // Wider than the clip's cut, more of it above: a cut that takes the top of the head off is what we're here to see.
      const f = p.frame, base = f ? area({ x: f.x - f.w * 0.3, y: f.y - f.h * 0.4, w: f.w * 1.6, h: f.h * 1.6 }) : p.room, scores = await scoresFor(small, base, W), had = new Set<number>(), seen: { v: Verdict; order: number; shot: number; head: Box; detail?: number }[] = [];
      let wide = false;
      const face = measured[i], widths = (face.filter(Boolean) as Face[]).map((x) => x.mesh.w).sort((a, b) => a - b), sure = widths.length >= shots.length * 0.4 && widths[widths.length >> 1] >= SMALL_FACE;
      const ranked = sure ? rankFaces(face, scores) : null;
      // A second look when none is really good, a third only when their eyes are shut in everything so far.
      for (let round = 0; round < 3 && !(round === 2 && bestOf(seen)); round++) {
        // Their eyes were open but the head ran out of the square: those same moments again, in all of their picture.
        const again = seen.filter((x) => x.v.eyes === "open" && !x.v.covered).map((x) => x.shot);
        wide ||= round > 0 && (!!f || !!ranked) && seen.some((x) => !x.v.whole_head);
        const more = ranked ? bestMoments(ranked, MEASURED, had) : pickMoments(scores, LOOKS - (wide ? again.length : 0), had);
        // Measured: round their own head at that moment, close enough to see the eyes, with all the hair a head can have.
        const near = (shot: number) => { const h = ranked && face[shot] ? headOf(face[shot]!.mesh) : null; return h ? area({ x: h.x - h.w * 0.2, y: h.y - h.h * 0.25, w: h.w * 1.4, h: h.h * 1.4 }) : f ? base : null; };
        let cells = [...(wide ? again : []), ...more].sort((a, b) => a - b).map((shot) => ({ shot, cut: wide ? p.room : near(shot) ?? p.room }));
        cells.forEach((c) => had.add(c.shot));
        if (!cells.length) break;
        if (!ranked && !wide) {
          // Find their head first, for a close look: from where they usually sit, their eyes are a few dots.
          const s = await sheetOf(shots, cells, W, H), a = await ask(s.jpg, ASK_FIND(cells.length), FIND); asks++; costUsd += a.costUsd; keep?.(`find-${i}-${round}`, s.jpg);
          const heads = ((a.input as { heads?: { n: number; x: number; y: number; w: number; h: number }[] } | null)?.heads ?? []).filter((h) => Number.isInteger(h?.n) && h.n >= 1 && h.n <= cells.length && [h.x, h.y, h.w, h.h].every((k) => typeof k === "number" && k >= 0 && k <= 1) && h.w > 0.01 && h.h > 0.01);
          // Where the clip is framed we know somebody sits, so a moment they weren't found in is looked at as it is.
          cells = cells.flatMap((c, k) => { const h = heads.find((x) => x.n === k + 1), b = h && s.back(h.n, h); return b ? [{ shot: c.shot, cut: area({ x: b.x - b.w * 0.45, y: b.y - b.h * 0.4, w: b.w * 1.9, h: b.h * 1.9 }) }] : f ? [c] : []; });
          if (!cells.length) continue;
        }
        const s = await sheetOf(shots, cells, W, H), a = await ask(s.jpg, ASK_PICK(cells.length), TOOL); asks++; costUsd += a.costUsd; keep?.(`sheet-${i}-${round}`, s.jpg);
        const got = verdictsOf(a.input, cells.length).map((v, order) => ({ v, order: order + round * 3, shot: cells[v.n - 1].shot, head: s.back(v.n, v) }));
        // Against the edge of the square, with more of their picture beyond it: cut, whatever the judge said.
        for (const g of got) { const c = cells[g.v.n - 1].cut; if ((g.v.y < 0.02 && c.y > p.room.y + 2) || (g.v.y + g.v.h > 0.98 && c.y + c.h < p.room.y + p.room.h - 2)) g.v = { ...g.v, whole_head: false }; }
        // Measured shut: shut, whatever the judge said. And the box holds the face we measured, however the judge drew it.
        if (ranked) for (const g of got) { const m = face[g.shot]; if (ranked[g.shot]?.shut) g.v = { ...g.v, eyes: "closed" }; if (m) { const x = Math.min(g.head.x, m.mesh.x), y = Math.min(g.head.y, m.mesh.y - m.mesh.h * 0.1); g.head = { x, y, w: Math.max(g.head.x + g.head.w, m.mesh.x + m.mesh.w) - x, h: Math.max(g.head.y + g.head.h, m.mesh.y + m.mesh.h) - y }; } }
        // Seen again in full: the wider look is the one to go by.
        if (wide && got.length) seen.splice(0, seen.length, ...seen.filter((x) => x.v.whole_head && !got.some((g) => g.shot === x.shot)));
        seen.push(...got);
        if (seen.some((x) => isGood(x.v))) break;
      }
      // Only the middle of each face, or a bookshelf behind the hair counts for more than the eyes. All at one size, so near and far count alike. Can't be measured: the judge's order, as ever.
      await Promise.all(seen.map(async (x) => { try { const { data, info } = await sharp(shots[x.shot].file).extract(whole({ x: x.head.x + x.head.w * 0.25, y: x.head.y + x.head.h * 0.3, w: x.head.w * 0.5, h: x.head.h * 0.5 }, W, H)).resize(80, 100, { fit: "fill" }).greyscale().raw().toBuffer({ resolveWithObject: true }); x.detail = detailOf(new Uint8Array(data), info.width, info.height); } catch { /* as ever */ } }));
      const best = bestOf(seen);
      return { pick: best ? { shot: best.shot, t: shots[best.shot].t, head: best.head, v: best.v } : null, seen: had.size, measured: !!ranked };
    };
    const main = both ? members[0] : people.length > 1 ? Math.max(0, theirs) : 0, found = job.shapes.length ? await Promise.all(people.map(look)) : null;
    // Somebody we found no good moment for: another person's moment is used for them too, rather than none at all.
    const picks = found && (both ? members.some((i) => found[i].pick) : found[main].pick) ? (found.map((f, i) => f.pick ?? found.find((x, j) => j !== i && x.pick)?.pick ?? null) as (Pick | null)[]) : null, none = found && !picks ? "no moment good enough to use" : "";
    if (none && !job.redo?.length) throw Object.assign(new Error(none), { final: true });
    // What was seen of a face is only told when faces may be measured.
    const note = picks ? found!.map((f, i) => !job.faces ? `person ${i + 1}: ${f.pick ? `${f.pick.t}s` : "nothing used"}, ${f.seen} moments looked at` : `person ${i + 1}: ${f.pick ? `${f.pick.t}s eyes ${f.pick.v.eyes}, ${f.pick.v.looking}, ${f.pick.v.mouth}${f.pick.v.whole_head ? "" : ", head cut in the recording"}` : "nothing good"} of ${f.seen}${f.measured ? ` (${measured[i].filter(Boolean).length} measured)` : ""}`).join("; ") : "";

    // Their name tag, on the very pictures that are drawn. Not found, or the question fails: drawn as before.
    const tags: (Box | null)[] = people.map(() => null);
    if (picks && !job.whole && job.shapes.some((s) => s !== "wide")) try {
      const cells = people.flatMap((p, i) => (picks[i] && (both ? members.includes(i) : i === main) ? [{ i, shot: picks[i]!.shot, cut: p.room }] : []));
      const s = await sheetOf(shots, cells, W, H, 640, 2), a = await ask(s.jpg, ASK_TAGS(cells.length), TAGS); asks++; costUsd += a.costUsd; keep?.("tags", s.jpg);
      const grey = async (k: number) => { const { data, info } = await sharp(shots[k].file).greyscale().raw().toBuffer({ resolveWithObject: true }); return { data: new Uint8Array(data), w: info.width, h: info.height }; };
      for (const t of (a.input as { tags?: (Part & { n: number })[] } | null)?.tags ?? []) {
        const c = cells[t?.n - 1];
        if (!c || tags[c.i] || ![t.x, t.y, t.w, t.h].every((k) => typeof k === "number" && k >= 0 && k <= 1) || t.w < 0.03 || t.h < 0.01 || t.h > 0.3) continue;
        // Between cameras, another moment is another picture.
        const others = job.cuts || c.cut === all ? [] : [0.1, 0.3, 0.5, 0.7, 0.9].map((k) => Math.floor(shots.length * k)).filter((k) => k !== c.shot);
        tags[c.i] = tightTag(s.back(t.n, t), await Promise.all([c.shot, ...others].map(grey)), c.cut);
      }
    } catch (err) { console.warn(`[thumbs ${job.clipId}] name tags not looked for: ${(err as Error).message.slice(0, 160)}`); }
    /** The cut, moved so the tag is all in or all out. The head comes first: no such cut, and it stays as it was. */
    const past = (cut: Box | null, head: Box | null, i: number, room: Box): Box | null => {
      const tag = tags[i];
      if (!cut || !tag || !head || !cutsTag(cut, tag)) return cut;
      for (const [air, sides] of AIR) { const need = withAir(head, room, air, sides), c = need.w <= room.w && need.h <= room.h ? clearOfTag(cut, need, tag, room) : null; if (c) return c; }
      return cut;
    };

    const draw = async (shot: number, cut: Box, to: { w: number; h: number }) => {
      const k = to.h / cut.h, img = sharp(shots[shot].file).extract(whole(cut, W, H)).resize(Math.round(to.w), Math.round(to.h), { fit: "fill", kernel: "lanczos3" });
      return (k > 1.5 ? img.sharpen({ sigma: 0.8 }) : img).toBuffer();
    };
    /** Moved past the edge by its podcaster: drawn as the clip draws it, by the same ffmpeg steps. */
    const drawPast = async (shot: number, cut: Box, room: Box, to: { w: number; h: number }, foot: number) => {
      const f = layersFor(cut, room, to, true, foot * H), n = `past-${++pastN}`, mask = path.join(dir, `${n}-mask.png`), out = path.join(dir, `${n}.png`);
      if (f.back) await sharp(maskOf(f), { raw: { width: f.sharp.to.w, height: f.sharp.to.h, channels: 1 } }).png().toFile(mask);
      const k = to.h / cut.h;
      await run("ffmpeg", ["-y", "-v", "error", "-i", shots[shot].file, ...(f.back ? ["-i", mask] : []), "-filter_complex", fillFilter("[0:v]", f, to, "[1:v]", "[v]", 0, k > 1.5 ? ":flags=lanczos,unsharp=5:5:0.7:3:3:0" : "").join(";"), "-map", "[v]", "-frames:v", "1", out]);
      return sharp(out).resize(Math.round(to.w), Math.round(to.h), { fit: "fill" }).toBuffer();
    };
    let pastN = 0;
    /** Their place reaches past the edge, and the head at this moment is whole in it: drawn there, not pulled back inside. */
    const goes = (cut: Box, room: Box, head: Box | null, fixed: boolean) => outside(cut, room) && (fixed || !head || (head.x >= cut.x && head.y >= cut.y && head.x + head.w <= cut.x + cut.w && head.y + head.h <= cut.y + cut.h));
    /** A picture over a soft copy of itself, for one that has another shape than its place. */
    const fitted = async (img: Buffer | string, cut: Box, w: number, h: number) => {
      const base = await sharp(img).extract(whole(cut, W, H)).toBuffer();
      const bg = await sharp(base).resize(w, h, { fit: "cover" }).blur(24).toBuffer();
      return sharp(bg).composite([{ input: await sharp(base).resize(w, h, { fit: "inside", withoutEnlargement: false }).toBuffer(), gravity: "centre" }]).toBuffer();
    };
    /** The whole recording at these moments: everyone after the first from their own moment, laid in its place. */
    const wholePicture = async (picks: (Drawn | null)[]): Promise<{ img: Buffer; at: number[] }> => {
      const a = picks.find((p) => p)!, shown = picks[main] ?? a;
      if (people.length < 2 || !picks.some((p, i) => i > 0 && p && p.shot !== a.shot)) return { img: await fs.readFile(shots[shown.shot].file), at: [shown.t] };
      const laid = await Promise.all(people.flatMap((p, i) => { const b = picks[i], r = whole(p.room, W, H); return i > 0 && b && b.shot !== a.shot ? [sharp(shots[b.shot].file).extract(r).toBuffer().then((input) => ({ input, left: r.left, top: r.top }))] : []; }));
      return { img: await sharp(shots[a.shot].file).composite(laid).jpeg({ quality: 95 }).toBuffer(), at: people.map((_, i) => (picks[i] ?? a).t) };
    };

    const band = [...job.shapes, ...(job.redo ?? []).map((x) => x.shape)].some((s) => s !== "wide") ? await titleBand(job.title, 1080, BAND_H, job.subtitle.toUpperCase()) : null;
    /** One shape, from these moments. fixed: the podcaster's own framing, drawn as it is; ours always keeps the whole head. */
    const paint = async (shape: Shape, picks: (Drawn | null)[], heads: (Box | null)[], sets: (FrameSet | undefined)[], fixed: boolean): Promise<ThumbPicture> => {
      const [SW, SH] = SIZE[shape], top = shape === "wide" ? 0 : BAND_H, sh = SH - top;
      const layers: OverlayOptions[] = [];
      let at: number[], split: ThumbPicture["split"] = null, parts: ThumbPicture["parts"];
      if (shape === "wide" || job.whole) {
        const p = await wholePicture(picks), near = Math.abs(W / H - SW / sh) < 0.02;
        layers.push({ input: near ? await sharp(p.img).resize(SW, sh, { fit: "fill", kernel: "lanczos3" }).toBuffer() : await fitted(p.img, all, SW, sh), left: 0, top });
        at = p.at;
      } else if (both) {
        const n = members.length, set = sets.find((f) => f?.length === n), rs = members.map((i) => people[i].room), hs = members.map((i) => heads[i]);
        const halves = n === 3 ? (set ? setThree(set, rs, src, SW, SH, top) : threeFor(rs, SW, SH, top, hs)) : set ? setHalves(set, rs as [Box, Box], src, SW, SH, top) : halvesFor(rs as [Box, Box], SW, SH, top, hs as [Box | null, Box | null]);
        const places = halves?.map((h) => h.to) ?? (n === 3 ? panelsFor(3, SW, SH, top) : setHalves([[{ x: 0.5, y: 0.5, h: 1 }], [{ x: 0.5, y: 0.5, h: 1 }]], [all, all], src, SW, SH, top).map((h) => h.to));
        for (const [k, i] of Array.from(members.entries())) {
          const to = places[k], aspect = to.w / to.h, room = people[i].room, start = halves?.[k].crop ?? setCrop({ x: mid(room).x / W, y: mid(room).y / H, h: 1 }, room, aspect, src), cut = heads[i] && !fixed ? past(keepHead(start, heads[i]!, room, aspect), heads[i], i, room) : start;
          layers.push({ input: goes(start, room, heads[i], fixed) ? await drawPast(picks[i]!.shot, start, room, to, set?.[k][0].foot ?? 0) : cut ? await draw(picks[i]!.shot, cut, to) : await fitted(shots[picks[i]!.shot].file, allOfHead(heads[i]!, room, aspect), Math.round(to.w), Math.round(to.h)), left: Math.round(to.x), top: Math.round(to.y) });
        }
        at = members.map((i) => picks[i]!.t);
        const [a, b] = places;
        if (n === 3) parts = places.map((p) => [p.x / SW, p.y / SH, p.w / SW, p.h / SH]);
        else split = b.y > a.y ? { axis: "y", at: (a.y + a.h + b.y) / 2 / SH } : { axis: "x", at: (a.x + a.w + b.x) / 2 / SW };
      } else {
        const p = picks[main] ?? picks[0]!, head = heads[main] ?? heads[0] ?? null, aspect = SW / sh, set = sets.find((f) => f?.length === 1);
        let room = people[main].room;
        // Between cameras, two may be side by side at this moment: then only the one we picked is in the picture.
        if (room === all && head) { const { data, info } = await sharp(shots[p.shot].file).resize(480).removeAlpha().raw().toBuffer({ resolveWithObject: true }), rgb = new Uint8Array(data), pair = findPair(rgb, info.width, info.height), k = W / info.width; if (pair && !pair.edges) { const r = [pair.first, pair.second].map((t) => { const b = pictureIn(rgb, info.width, t); return { x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k }; }).find((t) => mid(head).x >= t.x && mid(head).x <= t.x + t.w && mid(head).y >= t.y && mid(head).y <= t.y + t.h); if (r) room = r; } }
        const start = set ? setCrop(set[0][0], room, aspect, src) : head ? frameHead(head, room, aspect, src) : setCrop({ x: mid(room).x / W, y: mid(room).y / H, h: 1 }, room, aspect, src), cut = head && !fixed ? past(keepHead(start, head, room, aspect), head, main, room) : start;
        layers.push({ input: goes(start, room, head, fixed) ? await drawPast(p.shot, start, room, { w: SW, h: sh }, set?.[0][0].foot ?? 0) : cut ? await draw(p.shot, cut, { w: SW, h: sh }) : await fitted(shots[p.shot].file, allOfHead(head!, room, aspect), SW, sh), left: 0, top });
        at = [p.t];
      }
      if (band && top) layers.push({ input: band, left: 0, top: 0 });
      return { shape, at, top: top / SH, split, ...(parts ? { parts } : {}), jpg: await sharp({ create: { width: SW, height: SH, channels: 3, background: "#000741" } }).composite(layers).jpeg({ quality: 86, mozjpeg: true }).toBuffer() };
    };

    const pictures: ThumbPicture[] = [], redone: ThumbPicture[] = [];
    if (found && picks) for (const shape of job.shapes) pictures.push(await paint(shape, picks, picks.map((p, i) => (both && !found[i].pick ? null : p?.head ?? null)), [job.set[shape as "square"], job.cuts ? undefined : job.auto[shape as "square"]], false));

    // Their own thumbnails after an edit: the same moments and their framing, with the new words. One we can't draw stays as it was.
    for (const r of job.redo ?? []) try {
      const at: Drawn[] = [];
      for (const [k, t] of Array.from(r.at.entries())) {
        const file = path.join(dir, `r-${r.shape}-${k}.jpg`);
        await run("ffmpeg", ["-y", "-v", "error", "-ss", String(job.startSec + t), "-i", job.url, "-frames:v", "1", "-vf", "scale='min(1920,iw)':-2", "-q:v", "2", file]);
        shots.push({ file, t }); at.push({ shot: shots.length - 1, t });
      }
      const mine = at.length === people.length ? at : people.map((_, i) => at[both && at.length === members.length ? Math.max(0, members.indexOf(i)) : 0]), fixed = !!r.frames && r.frames.length === Math.max(1, members.length);
      const heads = await Promise.all(people.map(async (p, i) => {
        if (fixed || !find || r.shape === "wide") return null;
        const { data, info } = await sharp(shots[mine[i].shot].file).removeAlpha().raw().toBuffer({ resolveWithObject: true }), c = p.frame && mid(p.frame);
        const f = (await find.faces({ data: new Uint8Array(data.buffer, data.byteOffset, data.length), w: info.width, h: info.height }, p.room)).sort((a, b) => (c ? Math.hypot(mid(a.mesh).x - c.x, mid(a.mesh).y - c.y) - Math.hypot(mid(b.mesh).x - c.x, mid(b.mesh).y - c.y) : b.mesh.w - a.mesh.w))[0];
        return f ? headOf(f.mesh) : null;
      }));
      const s: Shape = r.shape, sets: (FrameSet | undefined)[] = s === "wide" ? [] : fixed ? [r.frames!] : [job.set[s as "square"], job.cuts ? undefined : job.auto[s as "square"]];
      // Nothing says where they are: theirs stays as it was, rather than a guess with the head cut off.
      if (r.shape !== "wide" && !job.whole && !both && !fixed && !sets.some((f) => f?.length === 1) && !heads[main]) continue;
      redone.push({ ...(await paint(r.shape, mine, heads, sets, fixed)), at: r.at });
    } catch (err) { console.warn(`[thumbs ${job.clipId}] their ${r.shape} one stays as it was: ${(err as Error).message.slice(0, 160)}`); }
    if (!pictures.length && !redone.length) throw new Error(none || "none of theirs could be drawn again");
    return { pictures, redone, costUsd, asks, note: [note || none, redone.length ? `${redone.length} of theirs drawn again` : ""].filter(Boolean).join("; ") };
  } catch (err) {
    throw Object.assign(err as Error, { costUsd, asks });
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// The lane
// ---------------------------------------------------------------------------

let wake: (() => void) | null = null;
/** A clip is in (or was made again): ask for its thumbnail. Never throws, and nobody waits for the picture. */
export async function askForThumb(api: Api, which: { clipId: number } | { recordingId: number; startSec: number; endSec: number }): Promise<void> {
  try { await api("POST", "/api/agent/clip-thumbs/ask", which); wake?.(); } catch (err) { console.warn(`thumbnail not asked for: ${(err as Error).message.slice(0, 160)}`); }
}

/** One at a time. Woken when a clip is done; otherwise a look once a minute, for older clips an admin asked for. */
export async function thumbLane(api: Api, run: Run, ask: Ask = askClaude): Promise<void> {
  for (;;) {
    try {
      for (;;) {
        const { job } = await api<{ job: ThumbJob | null }>("POST", "/api/agent/clip-thumbs/claim", {});
        if (!job) break;
        const t0 = Date.now(), tag = `[thumbs ${job.clipId}]`;
        try {
          const r = await makeThumbs(job, run, ask), ms = Date.now() - t0;
          await api("POST", `/api/agent/clip-thumbs/${job.clipId}/done`, { claim: job.claim, look: job.look, ms, costUsd: r.costUsd, asks: r.asks, note: r.note, pictures: r.pictures.map((p) => ({ shape: p.shape, at: p.at, top: p.top, split: p.split, ...(p.parts ? { parts: p.parts } : {}), jpg: p.jpg.toString("base64") })), redone: r.redone.map((p) => ({ shape: p.shape, at: p.at, jpg: p.jpg.toString("base64"), key: job.redo?.find((x) => x.shape === p.shape)?.key })) });
          console.log(`${tag} ${r.pictures.length} pictures in ${(ms / 1000).toFixed(1)}s, $${r.costUsd.toFixed(4)}: ${r.note}`);
        } catch (err) {
          const e = err as Error & { costUsd?: number; asks?: number; final?: boolean };
          console.warn(`${tag} ${e.message.slice(0, 300)}`);
          await api("POST", `/api/agent/clip-thumbs/${job.clipId}/failed`, { claim: job.claim, error: e.message.slice(0, 300), ms: Date.now() - t0, costUsd: e.costUsd ?? 0, asks: e.asks ?? 0, final: e.final === true }).catch(() => {});
        }
      }
    } catch (err) {
      console.error("[thumbs] poll failed:", (err as Error).message);
    }
    await new Promise<void>((r) => { const t = setTimeout(r, 60_000); wake = () => { clearTimeout(t); r(); }; });
    wake = null;
  }
}
