// A second look at a finished clip (Andrew's yes, 24 Dec 2026: "Yes, add the check"). After the clip is in, Claude looks at eight
// stills of each shape, captions and all: is a head cut off, are the words over a face, is it the wrong person? Empty black bars are
// measured, for nothing. Something wrong: that shape is drawn once more with what we now know, looked at again, and the better of the
// two stays. PM's rules, 24 Dec:
//   - only the framing and where the captions sit change; never the words, never the timing;
//   - once, never in a loop. The clip is on the podcaster's screen before we start, so nothing here can hold it back or lose it;
//   - never a clip its podcaster has edited, and no credits;
//   - hair or an ear clipped for under a second is "small", counted apart from a real cut;
//   - no picture is saved, and the face finder (agent/faces.ts) isn't used.
// Which clips, and whether the better one is really put in: server/clipChecks.ts. Watch: everything but that.
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { BAND_H } from "./clipBand.js";
import { textPath } from "../server/textPath.js";
import { captionSpot, headOver, panelsFor, wideSpot, type Box, type Head } from "./pairFrame.js";
import { captionLayout, type CaptionStyle } from "./wordCaptions.js";

type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;
type Run = (cmd: string, args: string[]) => Promise<string>;
export type Shape = "vertical" | "square" | "wide";
export const SIZE: Record<Shape, [number, number]> = { vertical: [1080, 1920], square: [1080, 1080], wide: [1920, 1080] };
/** What the clip was framed from (framingFor in agent/clipper.ts), as much of it as we read or change. */
export type Geo = {
  whole?: Box | null; left?: Box | null; right?: Box | null; solo?: Box[] | null; keepWhole?: boolean; focus?: Box | null;
  focusShots?: { from: number; to: number; focus: Box | null }[] | null; low?: (Head | null)[]; set?: { framing: Partial<Record<string, unknown[]>> };
  /** Each camera framed once (agent/cameraCut.ts). */ cams?: Record<Shape, { theirs?: unknown }>[] | null;
  two?: { pics: Box[]; heads: (Head | null)[] } | null; all?: { pics: Box[]; heads: (Head | null)[]; who: number[] } | null;
};
/** The clip as it was just made, and how to make a shape of it again: the same moment, the same words. */
export type Kit = {
  shapes: Shape[]; files: Record<Shape, string>; len: number; dir: string; geo: Geo; style?: CaptionStyle | null;
  /** One shape again. */ draw: (shape: Shape, file: string, geo: Geo, style: CaptionStyle | null | undefined) => Promise<void>;
  /** The one head in this part of the recording, `t` seconds into the clip. */ headAt: (pic: Box, t: number) => Promise<Box | null>;
  /** A small PNG of the recording at `t`, and its full size: for the bars. */ sourceAt: (t: number) => Promise<{ rgb: Uint8Array; w: number; h: number; full: { w: number; h: number } } | null>;
  upload: (file: string) => Promise<string>;
  /** Drawn another way than the rest: a fix we remembered (keptFor). */ own?: Partial<Record<Shape, Way>>;
  /** What to remember of a fix besides the fix: the recording's size, and the framing in the page's terms. */ keep?: (shape: Shape, geo: Geo) => Promise<{ src: { w: number; h: number }; auto?: unknown; pair?: number[] } | null>;
};
export type Way = { geo: Geo; style: CaptionStyle | null | undefined };

// A fix that was put in is remembered (PM, 24 Dec), so "Update clip" doesn't bring the bad framing back. The site keeps it with the clip
// (server/clipChecks.ts) and gives it back only while the clip has the same start, end and layout. Here: only for the same people in a
// recording of the same size. What the podcaster placed themselves always wins.
export type Kept = { kind: string; src: { w: number; h: number }; geo: Geo; /** Where the words went, when we moved them; by: how much smaller. */ words?: { pos: number; by: number; line?: true } };
/** Who shows, and how: a fix for two people is no use to a clip that now shows one. */
export const kindOf = (geo: Geo): string => (geo.all ? `three:${geo.all.who.join(",")}` : geo.two ? "two" : geo.keepWhole ? "whole" : "one");
export function keptOf(way: Way, was: CaptionStyle | null | undefined, src: { w: number; h: number }): Kept {
  const { set: _theirs, ...geo } = way.geo, own = way.style;
  return { kind: kindOf(geo), src: { w: src.w, h: src.h }, geo, ...(typeof own?.pos === "number" && own.pos !== was?.pos ? { words: { pos: own.pos, by: (own.scale || 1) / (was?.scale || 1), ...(own.line ? { line: true as const } : {}) } } : {}) };
}
/** How to draw this shape with the fix we remember, or null: as if there were none. */
export function useKept(kept: unknown, shape: Shape, geo: Geo, style: CaptionStyle | null | undefined, src: { w: number; h: number } | null): Way | null {
  const k = kept as Kept | null | undefined;
  if (!k || typeof k !== "object" || !k.geo || typeof k.geo !== "object" || !src || k.src?.w !== src.w || k.src?.h !== src.h || k.kind !== kindOf(geo) || kindOf(k.geo) !== k.kind || geo.set?.framing[shape] || geo.cams?.some((c) => c[shape]?.theirs)) return null;
  // The heads for the wide captions were looked for just now; the people's own choices are from now too.
  const { set: _old, ...was } = k.geo, w = k.words, move = !!w && w.pos > 0 && w.pos < 1 && w.by > 0.3 && w.by <= 1.01 && style?.pos == null;
  return { geo: { ...geo, ...was, cams: was.cams ?? null, ...(geo.low ? { low: geo.low } : {}) }, style: move ? { scale: (style?.scale || 1) * w.by, pos: w.pos, ...(w.line ? { line: true } : {}) } : style };
}
/** The fixes to draw this clip with. The site can't say: none, and the clip is made as it would have been. */
export async function keptFor(api: Api, clipId: number, shapes: Shape[], geo: Geo, style: CaptionStyle | null | undefined, src: { w: number; h: number } | null): Promise<Partial<Record<Shape, Way>>> {
  const out: Partial<Record<Shape, Way>> = {};
  try {
    const { kept } = await api<{ kept?: Partial<Record<Shape, unknown>> }>("GET", `/api/agent/clip-checks/${clipId}/kept`);
    for (const s of shapes) { const w = kept?.[s] ? useKept(kept[s], s, geo, style, src) : null; if (w) out[s] = w; }
  } catch (err) { console.warn(`[clip ${clipId}] fixes not read: ${(err as Error).message.slice(0, 160)}`); }
  return out;
}

const STILLS = 8, CLOSE = 3, MAX_MS = 90_000;
const MODEL = () => process.env.CHECK_MODEL || "claude-sonnet-5-6";
const priceOf = (model: string) => (model.includes("haiku") ? { in: 0.1, out: 0.5 } : { in: 2, out: 10 });

// ---------------------------------------------------------------------------
// The sums, on their own so they can be tested without a video
// ---------------------------------------------------------------------------

/** When to look: close in at both ends, where people settle in and wrap up, and evenly in between. */
export function stillTimes(len: number, n = STILLS): number[] {
  const from = Math.min(0.5, len * 0.1), to = Math.max(from, len - from);
  return Array.from({ length: n }, (_, i) => Math.round((from + ((to - from) * i) / (n - 1)) * 100) / 100);
}

/**
 * Which of many small gray frames to look at: the clip in `n` equal parts, and of each the one least like the clip usually is. That's
 * where somebody leans, stands up or walks off, and it costs nothing to find. Captions change all the time, so where they are counts for little.
 */
export function oddOnes(frames: Uint8Array[], n = STILLS): number[] {
  if (frames.length <= n) return frames.map((_, i) => i);
  const px = frames[0].length, usual = new Float32Array(px), sway = new Float32Array(px), v: number[] = new Array(frames.length);
  for (let i = 0; i < px; i++) {
    for (let k = 0; k < frames.length; k++) v[k] = frames[k][i];
    usual[i] = [...v].sort((a, b) => a - b)[v.length >> 1];
    sway[i] = v.reduce((a, x) => a + Math.abs(x - usual[i]), 0) / v.length;
  }
  const odd = frames.map((f) => { let sum = 0; for (let i = 0; i < px; i++) sum += Math.min(8, Math.abs(f[i] - usual[i]) / (sway[i] + 4)); return sum; });
  return Array.from({ length: n }, (_, k) => { const from = Math.floor((k * frames.length) / n), to = Math.floor(((k + 1) * frames.length) / n); let best = from; for (let i = from; i < to; i++) if (odd[i] > odd[best]) best = i; return best; });
}

/** What the judge said of one person in one still. The box: fractions of that still. */
export type Person = { x: number; y: number; w: number; h: number; cut: "none" | "hair_or_ear" | "face"; side: "left" | "right" | "top" | "bottom" | "none"; words: "clear" | "hair" | "face"; };
export type Still = { n: number; people: Person[]; shown: "talking" | "listening" | "nobody" | "cant_tell" };
const one = <T extends string>(v: unknown, of: readonly T[], or: T): T => of.find((x) => x === v) ?? or;
/** Only what we asked for, and only once for each still. A box that isn't one: left out, never guessed. */
export function stillsOf(v: unknown, count: number): Still[] {
  const list = (v as { stills?: unknown } | null)?.stills, seen = new Set<number>();
  if (!Array.isArray(list)) return [];
  return (list as Record<string, unknown>[]).flatMap((s) => {
    const n = Number(s?.n);
    if (!Number.isInteger(n) || n < 1 || n > count || seen.has(n)) return [];
    seen.add(n);
    const people = (Array.isArray(s.people) ? (s.people as Record<string, unknown>[]) : []).slice(0, 6).flatMap((p): Person[] => {
      const [x, y, w, h] = [p?.x, p?.y, p?.w, p?.h].map(Number);
      if (![x, y, w, h].every((k) => Number.isFinite(k) && k >= 0 && k <= 1) || w < 0.02 || h < 0.02) return [];
      const cut = one(p.cut, ["none", "hair_or_ear", "face"] as const, "none");
      return [{ x, y, w, h, cut, side: cut === "none" ? "none" : one(p.side, ["left", "right", "top", "bottom", "none"] as const, "none"), words: one(p.words, ["clear", "hair", "face"] as const, "clear") }];
    });
    return [{ n, people, shown: one(s.shown, ["talking", "listening", "nobody", "cant_tell"] as const, "cant_tell") }];
  });
}

/** How one shape did. head, words: stills with a head really cut, or words over a face. small: hair or an ear for under a second. */
export type Score = { head: number; words: number; small: number; bars: boolean; person: boolean; /** The seconds something was wrong. */ at: number[]; seen: number; /** Nobody in any still. */ empty?: true };
export type Seen = { t: number; still: Still };
const worst = (s: Still, what: "cut" | "words") => (s.people.some((p) => p[what] === "face") ? 2 : s.people.some((p) => p[what] !== "none" && p[what] !== "clear") ? 1 : 0);
/**
 * near: the same second looked at again, bigger, with half a second either side. A problem the closer look doesn't see was a false
 * alarm. Hair or an ear that is whole half a second before and after is small. A cut face is a cut, however short.
 */
export function scoreOf(seen: Seen[], near: Map<number, { before: Still | null; now: Still | null; after: Still | null }>, bars: boolean): Score {
  const out: Score = { head: 0, words: 0, small: 0, bars, person: false, at: [], seen: seen.length };
  for (const { t, still } of seen) {
    const close = near.get(t), s = close?.now ?? still;
    const cut = worst(s, "cut"), words = worst(s, "words");
    const brief = cut === 1 && !!close && [close.before, close.after].every((k) => k && worst(k, "cut") === 0);
    // Whole at that second and cut right beside it: the picture moved over too early or too late.
    const beside = !!close && [close.before, close.after].some((k) => k && worst(k, "cut") === 2);
    if (cut === 2 || beside || (cut === 1 && !brief)) out.head++;
    else if (cut === 1) out.small++;
    if (words === 2) out.words++;
    if (cut || beside || words === 2) out.at.push(t);
  }
  // One person on screen, and most of the time it's somebody who is only listening, or nobody at all.
  const alone = seen.filter(({ still }) => still.people.length <= 1 && still.shown !== "cant_tell");
  // Nobody in any of them: a cover picture and sound, most likely (24 Dec: a false alarm on two such clips). Not for one shape to say: missing().
  if (seen.length && seen.every(({ t, still }) => !(near.get(t)?.now ?? still).people.length)) out.empty = true;
  else out.person = alone.length >= 3 && alone.filter(({ still }) => still.shown !== "talking").length > alone.length * 0.6;
  return out;
}
/** Shapes with nobody in them when another shape of the same clip does show somebody: framed on the wrong part of the picture. */
export function missing(scores: Partial<Record<Shape, Score>>): Shape[] {
  const all = Object.entries(scores) as [Shape, Score][];
  return all.some(([, s]) => !s.empty) ? all.filter(([, s]) => s.empty).map(([k]) => k) : [];
}
/** Worth making again: a real cut, words over a face, or bars. Never for something small, and the wrong person is only written down. */
export const needsFix = (s: Score) => s.head > 0 || s.words > 0 || s.bars;
/** Better, with nothing worse: otherwise the first one stays. */
export function isBetter(now: Score, was: Score): boolean {
  if (now.seen < was.seen || now.head > was.head || now.words > was.words || (now.bars && !was.bars) || (now.person && !was.person) || (now.empty && !was.empty)) return false;
  const sum = (s: Score) => s.head * 10 + s.words * 10 + (s.bars ? 10 : 0) + s.small;
  return sum(now) < sum(was);
}

type Pic = { rgb: Uint8Array; w: number; h: number };
/**
 * How far flat black reaches in from each edge of a part of the picture, in every one of the stills: a letterbox somebody left in.
 * True black only (video keeps a bar at 0): a dark room or a black shirt is never quite that, all the way along and all the time.
 * And a bar ends in one straight line, with picture all along it. Black that ends in a curve or a shoulder is somebody's backdrop.
 */
export function barsIn(pics: Pic[], part: Box): { left: number; right: number; top: number; bottom: number } {
  const none = { left: 0, right: 0, top: 0, bottom: 0 };
  if (!pics.length) return none;
  const x0 = Math.max(0, Math.round(part.x)), y0 = Math.max(0, Math.round(part.y)), x1 = Math.min(pics[0].w, Math.round(part.x + part.w)), y1 = Math.min(pics[0].h, Math.round(part.y + part.h));
  const black = (x: number, y: number) => pics.every((p) => { const i = (y * p.w + x) * 3; return p.rgb[i] <= 8 && p.rgb[i + 1] <= 8 && p.rgb[i + 2] <= 8; });
  const col = (x: number) => { for (let y = y0; y < y1; y += 2) if (!black(x, y)) return false; return true; };
  const row = (y: number) => { for (let x = x0; x < x1; x += 2) if (!black(x, y)) return false; return true; };
  const run = (from: number, to: number, step: number, is: (k: number) => boolean) => { let n = 0; for (let k = from; k !== to && is(k); k += step) n++; return n; };
  const left = run(x0, x1, 1, col);
  // All black (a camera that's off): there's nothing to trim it to.
  if (left >= x1 - x0) return none;
  const b = { left, right: run(x1 - 1, x0, -1, col), top: run(y0, y1, 1, row), bottom: run(y1 - 1, y0, -1, row) };
  /** Picture along nearly all of this line, corners that belong to another bar left out. */
  const line = (from: number, to: number, is: (k: number) => boolean) => { let n = 0, all = 0; for (let k = from; k < to; k++) { all++; if (!is(k)) n++; } return all > 0 && n >= all * 0.8; };
  const across = (x: number) => line(y0 + b.top, y1 - b.bottom, (y) => black(x, y)), along = (y: number) => line(x0 + b.left, x1 - b.right, (x) => black(x, y));
  return { left: b.left && across(x0 + b.left + 1) ? b.left : 0, right: b.right && across(x1 - b.right - 2) ? b.right : 0, top: b.top && along(y0 + b.top + 1) ? b.top : 0, bottom: b.bottom && along(y1 - b.bottom - 2) ? b.bottom : 0 };
}
/** Wide enough to see: more than one part in fifty. */
const wide = (b: ReturnType<typeof barsIn>, part: Box) => Math.max(b.left, b.right) > part.w * 0.02 || Math.max(b.top, b.bottom) > part.h * 0.02;
/** Each person's part of the shape, below the title. */
export function partsIn(shape: Shape, people: number): Box[] {
  const [W, H] = SIZE[shape], band = shape === "wide" ? 0 : BAND_H, h = H - band;
  if (shape === "wide" || people < 2) return [{ x: 0, y: band, w: W, h }];
  if (people === 3) return panelsFor(3, W, H, band);
  return shape === "vertical" ? [0, 1].map((k) => ({ x: 0, y: band + (k * h) / 2 + k * 2, w: W, h: h / 2 - 2 })) : [0, 1].map((k) => ({ x: (k * W) / 2 + k * 2, y: band, w: W / 2 - 2, h }));
}
export const hasBars = (pics: Pic[], shape: Shape, people: number): boolean => {
  if (!pics.length) return false;
  const k = pics[0].w / SIZE[shape][0];
  return partsIn(shape, people).some((p) => { const at = { x: p.x * k + 1, y: p.y * k + 1, w: p.w * k - 2, h: p.h * k - 2 }; return wide(barsIn(pics, at), at); });
};

/** How many people this shape shows, when we know. */
export const shownIn = (geo: Geo, shape: Shape): number => (shape === "wide" ? 1 : geo.set?.framing[shape]?.length ?? (geo.all?.who.length === 3 ? 3 : geo.two || (geo.left && geo.right) ? 2 : 1));

/** The captions' own place, clear of every face the judge saw. null: they are as clear as they can be. */
export function clearPlace(shape: Shape, seen: Seen[], style: CaptionStyle | null | undefined): CaptionStyle | null {
  const [W, H] = SIZE[shape], all = seen.flatMap(({ still }) => still.people);
  if (!all.length) return null;
  // Over the whole picture there's little room below a chin: one line at a time, as for three people.
  if (shape === "wide") style = { scale: 1, pos: null, ...style, line: true };
  const box = (p: Person): Box => ({ x: p.x * W, y: p.y * H, w: p.w * W, h: p.h * H }), usual = captionLayout(shape, W, H, style, shape === "wide" ? 0 : BAND_H), want = usual.y + usual.h / 2;
  // Whoever is where: one face for each side-by-side or stacked place, and everywhere it goes.
  const spots: { usual: Box; looks: Box[] }[] = [];
  for (const b of all.map(box)) {
    const near = spots.find((s) => Math.abs(s.usual.x + s.usual.w / 2 - b.x - b.w / 2) < Math.max(b.w, s.usual.w) && Math.abs(s.usual.y + s.usual.h / 2 - b.y - b.h / 2) < Math.max(b.h, s.usual.h));
    if (near) near.looks.push(b); else spots.push({ usual: b, looks: [b] });
  }
  for (const s of spots) { const mid = (k: "x" | "y" | "w" | "h") => { const v = s.looks.map((b) => b[k]).sort((a, b) => a - b); return v[v.length >> 1]; }; s.usual = { x: mid("x"), y: mid("y"), w: mid("w"), h: mid("h") }; }
  const free = shape === "wide" ? wideSpot(spots, H, usual.h, want) : captionSpot(spots, H, BAND_H, usual.h, want);
  return free && Math.abs(free.centre - want) > H * 0.004 ? { scale: (style?.scale || 1) * free.scale, pos: free.centre / H, ...(style?.line ? { line: true } : {}) } : null;
}

/** Every look we had of a head, and the new ones. */
export function withLooks(head: Head | null, looks: { t: number; b: Box | null }[]): Head | null {
  const all = [...(head?.seen ?? (head ? [{ t: -1, b: head as Box }] : [])), ...looks.filter((l): l is { t: number; b: Box } => !!l.b)].sort((a, b) => a.t - b.t);
  return all.length ? headOver(all.map((l) => l.b), all.map((l) => Math.max(0, l.t))) : head;
}
const around = (a: Box, b: Box): Box => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };

// ---------------------------------------------------------------------------
// Looking
// ---------------------------------------------------------------------------

const TOOL = {
  name: "clip_stills",
  description: "What each numbered still of a finished video clip shows.",
  input_schema: {
    type: "object" as const,
    properties: {
      stills: {
        type: "array", description: "One entry for every numbered still.",
        items: {
          type: "object",
          properties: {
            n: { type: "integer", description: "The still's number, printed above it." },
            people: {
              type: "array", description: "Everyone whose head, or part of it, is in the still.",
              items: {
                type: "object",
                properties: {
                  x: { type: "number", description: "A tight box round the part of the head you can see, hair to chin, ear to ear. Left edge, 0 to 1 of that one still." },
                  y: { type: "number", description: "Top edge, 0 to 1 of that still." }, w: { type: "number" }, h: { type: "number" },
                  cut: { type: "string", enum: ["none", "hair_or_ear", "face"], description: "Is any of the head missing past an edge of that person's picture (the still's edge, the title bar, or the line between two people)? none: all of it is there, even if it touches the edge. hair_or_ear: only some hair, a hat or an ear. face: the forehead, an eye, a cheek, the mouth or the chin." },
                  side: { type: "string", enum: ["left", "right", "top", "bottom", "none"], description: "Which side is missing." },
                  words: { type: "string", enum: ["clear", "hair", "face"], description: "Are the large caption words drawn over this head? face: over any of it from the eyebrows to the bottom of the chin. The lips and the chin count, even if only the edge of one word touches them. hair: only over the hair. Words on the neck, shirt or background are clear. A shirt label or name tag is not a caption." },
                },
                required: ["x", "y", "w", "h", "cut", "side", "words"],
              },
            },
            shown: { type: "string", enum: ["talking", "listening", "nobody", "cant_tell"], description: "With one person in the still: are they the one talking? listening: the mouth is shut and they are clearly attending to somebody else. nobody: no person on camera at all, only a cover picture, a logo, an empty room and so on. cant_tell: more than one person, or you aren't sure." },
          },
          required: ["n", "people", "shown"],
        },
      },
    },
    required: ["stills"],
  },
};
export type Ask = (sheet: Buffer, prompt: string, count: number) => Promise<{ input: unknown; costUsd: number }>;
export const askClaude: Ask = async (sheet, prompt) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("no Claude key");
  const model = MODEL(), price = priceOf(model), client = new Anthropic({ apiKey: key, timeout: 45_000, maxRetries: 1 });
  // It thinks first and can't be made to use a tool, so it's asked to, as the thumbnails do (agent/clipThumbs.ts).
  const res = await client.messages.create({ model, max_tokens: 6000, output_config: { effort: "low" }, tools: [TOOL], tool_choice: { type: "auto" }, messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: sheet.toString("base64") } }, { type: "text", text: prompt }] }] } as unknown as Anthropic.MessageCreateParamsNonStreaming);
  const use = res.content.find((c) => c.type === "tool_use");
  return { input: use?.type === "tool_use" ? use.input : null, costUsd: (res.usage.input_tokens * price.in + res.usage.output_tokens * price.out) / 1e6 };
};
const SHOWS: Record<Shape, string> = { vertical: "an upright phone video", square: "a square video", wide: "a widescreen video" };
const prompt = (shape: Shape, count: number, close = false) => `These are ${count} numbered stills from one finished clip, ${SHOWS[shape]}${shape === "wide" ? "" : " with a dark title bar across the top"}. Large caption words are drawn on it. ${close ? "They are close together in time, so look at each one on its own. " : ""}Two or three people may each have their own part of the picture. Count only people on camera: a face on a cover picture, a poster, a logo or a photo of somebody is not a person here, so leave it out. For every still, use clip_stills to say who is in it, whether any head is cut off, and whether the captions cover a face. Look carefully at each head's top, sides and chin. Report only what you can really see: a head that is whole but close to an edge is not cut.`;

type Shot = { t: number; file: string };
async function grab(run: Run, file: string, t: number, dir: string, tag: string): Promise<Shot | null> {
  const out = path.join(dir, `${tag}-${Math.round(t * 100)}.jpg`);
  try { await run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-ss", String(t), "-i", file, "-frames:v", "1", "-q:v", "3", out]); await fs.access(out); return { t, file: out }; } catch { return null; }
}
/** Numbered stills on one sheet, the numbers above them so they hide nothing. Outlines, not type: the worker's box has no fonts. */
async function sheetOf(shots: Shot[], shape: Shape, cols: number): Promise<Buffer> {
  const [W, H] = SIZE[shape], rows = Math.ceil(shots.length / cols), k = Math.min(1540 / (cols * W), 1540 / (rows * H)), w = Math.floor(W * k), h = Math.floor(H * k), TOP = 28, GAP = 6;
  const x = (i: number) => (i % cols) * (w + GAP), y = (i: number) => Math.floor(i / cols) * (h + TOP + GAP), FW = cols * (w + GAP) - GAP, FH = rows * (h + TOP + GAP) - GAP;
  const marks = shots.map((_, i) => textPath(String(i + 1), { x: x(i) + w / 2, y: y(i) + 22, size: 22, weight: "heavy", fill: "#000", anchor: "middle" })).join("");
  return sharp({ create: { width: FW, height: FH, channels: 3, background: "#fff" } })
    .composite([...(await Promise.all(shots.map(async (s, i) => ({ input: await sharp(s.file).resize(w, h, { fit: "fill" }).toBuffer(), left: x(i), top: y(i) + TOP })))), { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${FW}" height="${FH}">${marks}</svg>`), left: 0, top: 0 }])
    .jpeg({ quality: 88 }).toBuffer();
}
/** When to look at this file: see oddOnes. Can't be read that way: evenly. */
async function timesFor(run: Run, file: string, len: number, dir: string, tag: string): Promise<number[]> {
  const RATE = 4, w = 48, h = 48, raw = path.join(dir, `${tag}.gray`);
  try {
    await run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", file, "-an", "-vf", `fps=${RATE},scale=${w}:${h}:flags=area,format=gray`, "-f", "rawvideo", raw]);
    const all = new Uint8Array(await fs.readFile(raw)), n = Math.min(Math.floor(all.length / (w * h)), Math.floor((len - 0.2) * RATE));
    if (n < STILLS * 2) return stillTimes(len);
    // The first frames may still be fading in.
    const skip = 1, frames = Array.from({ length: n - skip }, (_, i) => all.subarray((i + skip) * w * h, (i + skip + 1) * w * h));
    return oddOnes(frames).map((i) => Math.round(((i + skip) / RATE) * 100) / 100);
  } catch { return stillTimes(len); } finally { await fs.rm(raw, { force: true }).catch(() => {}); }
}
const small = async (s: Shot): Promise<Pic> => { const { data, info } = await sharp(s.file).resize(360).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return { rgb: new Uint8Array(data), w: info.width, h: info.height }; };

export type Spent = { costUsd: number; asks: number; /** Out of time: nothing more is asked. */ over?: boolean; /** What took how long, for whoever looks after this. */ steps?: string[]; /** Begun and not finished yet, and when. */ open?: Map<string, number> };
async function timed<T>(spent: Spent, what: string, work: () => Promise<T>): Promise<T> {
  const t = Date.now(), open = (spent.open ??= new Map());
  open.set(what, t);
  try { return await work(); } finally { open.delete(what); if (!spent.over) (spent.steps ??= []).push(`${what} ${took(t)}`); }
}
const took = (t: number) => `${Math.round((Date.now() - t) / 100) / 10}s`;
const spentOn = (s: Spent) => ({ costUsd: s.costUsd, asks: s.asks, steps: (s.steps ?? []).join(", ") });
export type Look = { score: Score; seen: Seen[] };
/** One finished shape. Throws when it can't be judged: then nothing is changed. */
export async function lookAt(run: Run, file: string, shape: Shape, len: number, people: number, dir: string, tag: string, spent: Spent, ask: Ask, again?: { times: number[]; /** Went wrong before, the worst first: looked at closely whatever we see now. */ close: number[] }): Promise<Look> {
  const times = again?.times ?? (await timed(spent, `${tag} pick stills`, () => timesFor(run, file, len, dir, tag)));
  const shots = (await Promise.all(times.map((t) => grab(run, file, Math.min(t, Math.max(0, len - 0.15)), dir, tag)))).map((s, i) => s && { ...s, t: times[i] }).filter((s): s is Shot => !!s);
  if (shots.length < Math.min(4, times.length)) throw new Error(`only ${shots.length} stills of the ${shape}`);
  // Checked again when the pictures are ready: making them can take a while on a busy machine, and nobody would use the answer.
  const inTime = () => { if (spent.over) throw new Error("out of time"); };
  const judge = async (of: Shot[], cols: number, close: boolean) => { inTime(); const a = await timed(spent, `${tag} ${close ? "closer look" : "look"}`, async () => { const sheet = await sheetOf(of, shape, cols); inTime(); return ask(sheet, prompt(shape, of.length, close), of.length); }); spent.asks++; spent.costUsd += a.costUsd; return stillsOf(a.input, of.length); };
  // A closer look at what seems wrong: each second again, with half a second either side.
  const near = new Map<number, { before: Still | null; now: Still | null; after: Still | null }>();
  const closer = async (ts: number[]) => {
    const at = ts.flatMap((t) => [t - 0.5, t, t + 0.5]), more = await Promise.all(at.map((t) => (t >= 0 && t <= len - 0.1 ? grab(run, file, t, dir, `${tag}-near`) : null))), have = more.filter((s): s is Shot => !!s);
    if (!have.length) return;
    const close = await judge(have, 3, true), of = (k: number) => { const s = more[k]; const c = s ? close.find((x) => x.n === have.indexOf(s) + 1) : null; /* Nobody found where we just saw somebody: not looked at, rather than fine. */ return c?.people.length ? c : null; };
    // Past the clip's own start or end there's nothing to be cut: a lean that runs into it is as short as what we can see.
    const edge: Still = { n: 0, people: [], shown: "cant_tell" };
    ts.forEach((t, k) => near.set(t, { before: at[k * 3] < 0 ? edge : of(k * 3), now: of(k * 3 + 1), after: at[k * 3 + 2] > len - 0.1 ? edge : of(k * 3 + 2) }));
  };
  // The second time we know where to look closely: both questions at once, since each takes Claude a while.
  const known = (again?.close ?? []).filter((t) => shots.some((s) => s.t === t)).slice(0, CLOSE), first = judge(shots, shape === "wide" ? 2 : 4, false);
  const [said] = await Promise.all([first, known.length ? closer(known) : null]);
  if (said.length < shots.length * 0.75) throw new Error(`only ${said.length} of ${shots.length} stills of the ${shape} were read`);
  const seen: Seen[] = said.map((still) => ({ t: shots[still.n - 1].t, still }));
  // The worst first. Something new the second time: a closer look at that as well.
  const wrong = seen.filter(({ t, still }) => !near.has(t) && !again?.close.includes(t) && (worst(still, "cut") || worst(still, "words") === 2)).sort((a, b) => worst(b.still, "cut") + worst(b.still, "words") - worst(a.still, "cut") - worst(a.still, "words")).slice(0, CLOSE);
  if (wrong.length) await closer(wrong.map(({ t }) => t));
  return { score: scoreOf(seen, near, hasBars(await Promise.all(shots.map(small)), shape, people)), seen: seen.map((s) => ({ t: s.t, still: near.get(s.t)?.now ?? s.still })) };
}

// ---------------------------------------------------------------------------
// Putting it right
// ---------------------------------------------------------------------------

/** What to draw with this time, or why there's nothing we can do. Everything that isn't about the problem stays as it was. */
export async function betterWay(kit: Kit, shape: Shape, look: Look): Promise<{ geo: Geo; style: CaptionStyle | null | undefined; did: string[] } | string> {
  const { geo, style } = kit, { score, seen } = look, did: string[] = [];
  if (geo.set?.framing[shape] || geo.cams?.some((c) => c[shape]?.theirs)) return "they placed the picture themselves";
  let next: Geo = { ...geo }, own = style;
  if (score.bars) {
    const pics = (await Promise.all(stillTimes(kit.len, 5).map((t) => kit.sourceAt(t).catch(() => null)))).filter((p): p is NonNullable<typeof p> => !!p);
    const trim = (b: Box): Box => {
      if (!pics.length) return b;
      const k = pics[0].w / pics[0].full.w, at = { x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k }, bars = barsIn(pics, at);
      if (!wide(bars, at)) return b;
      // One small pixel more, so no grey line of the bar's edge is left.
      const [l, r, t, m] = [bars.left, bars.right, bars.top, bars.bottom].map((v) => (v ? Math.ceil((v + 1) / k / 2) * 2 : 0)), n = { x: b.x + l, y: b.y + t, w: b.w - l - r, h: b.h - t - m };
      return n.w > b.w * 0.3 && n.h > b.h * 0.3 ? n : b;
    };
    const each = (l?: Box[] | null) => l?.map(trim) ?? null, was = JSON.stringify(next);
    next = { ...next, ...(next.whole ? { whole: trim(next.whole) } : {}), ...(next.left && next.right ? { left: trim(next.left), right: trim(next.right) } : {}), ...(next.solo ? { solo: each(next.solo) } : {}), ...(next.two ? { two: { ...next.two, pics: each(next.two.pics)! } } : {}), ...(next.all ? { all: { ...next.all, pics: each(next.all.pics)! } } : {}) };
    if (JSON.stringify(next) !== was) did.push("bars trimmed");
  }
  if (score.head || score.words) {
    // Look at the recording itself at the very seconds that went wrong: where the head really is, all of it.
    const at = score.at.slice(0, 4), looks = (pic: Box) => Promise.all(at.map(async (t) => ({ t, b: await kit.headAt(pic, t).catch(() => null) })));
    const found = (l: { b: Box | null }[]) => l.some((k) => k.b);
    if (shape === "wide") { /* The whole picture is shown: only the words can move. */ }
    else if (next.all?.who.length === 3 || next.two) {
      const pics = next.all?.who.length === 3 ? next.all.pics : next.two!.pics, old = next.all?.who.length === 3 ? next.all.heads : next.two!.heads, more = await Promise.all(pics.map(looks));
      if (more.some(found)) {
        const heads = pics.map((_, i) => withLooks(old[i], more[i]));
        if (next.all?.who.length === 3) next.all = { ...next.all, heads }; else next.two = { ...next.two!, heads };
        did.push(`${pics.length} heads looked for again`);
      }
    } else if (score.head && next.whole) {
      // Each camera framed closer, and a head was cut: back to the way it was, and that looked at again.
      if (next.cams) { next.cams = null; did.push("each camera framed the usual way"); }
      const roomOf = (f: Box) => next.solo?.find((p) => f.x + f.w / 2 >= p.x && f.x + f.w / 2 <= p.x + p.w && f.y + f.h / 2 >= p.y && f.y + f.h / 2 <= p.y + p.h) ?? next.whole!;
      // Somebody else's head, across the room, isn't theirs.
      const grow = async (f: Box, ts: number[]) => { const l = await Promise.all(ts.map((t) => kit.headAt(roomOf(f), t).catch(() => null))); return l.reduce<Box>((a, b) => (b && b.w < f.w * 2 && b.h < f.h * 2 && Math.abs(b.x + b.w / 2 - f.x - f.w / 2) < f.w && Math.abs(b.y + b.h / 2 - f.y - f.h / 2) < f.h ? around(a, b) : a), f); };
      if (next.focusShots?.length) {
        const shots = await Promise.all(next.focusShots.map(async (s) => { const ts = at.filter((t) => t >= s.from && t < s.to); return s.focus && ts.length ? { ...s, focus: await grow(s.focus, ts) } : s; }));
        if (JSON.stringify(shots) !== JSON.stringify(next.focusShots)) { next.focusShots = shots; did.push("the speaker looked for again"); }
      } else if (next.focus) {
        const focus = await grow(next.focus, at);
        if (JSON.stringify(focus) !== JSON.stringify(next.focus)) { next.focus = focus; did.push("the speaker looked for again"); }
      }
    }
    // The words: our place for them, never one the podcaster picked. With two or three people the drawing finds it from the heads.
    if (score.words && style?.pos != null) { if (!did.length) return "they placed the captions themselves"; }
    else if (score.words && (shape === "wide" || !(next.two || next.all?.who.length === 3) || !did.length)) { const p = clearPlace(shape, seen, style); if (p) { own = p; did.push("captions moved"); } }
  }
  return did.length ? { geo: next, style: own, did } : "nothing left to try";
}

export type Report = { before: Partial<Record<Shape, Score>>; after: Partial<Record<Shape, Score>>; better: Shape[]; files: Partial<Record<Shape, string>>; notes: string[]; stop?: string; ways: Partial<Record<Shape, Way>> };
const blank = (): Report => ({ before: {}, after: {}, better: [], files: {}, notes: [], ways: {} });
/** The whole of it: look, one try, look again. Never throws: what went wrong is in the notes, and the clip stays as it is. */
export async function checkKit(kit: Kit, run: Run, spent: Spent, ask: Ask = askClaude, /** Filled in as we go: what there is when time runs out. */ out: Report = blank()): Promise<Report> {
  const dir = path.join(kit.dir, `check-${Math.random().toString(36).slice(2, 8)}`);
  await fs.mkdir(dir, { recursive: true });
  await Promise.all(kit.shapes.map(async (shape) => {
    const mine = kit.own?.[shape] ? { ...kit, ...kit.own[shape] } : kit;
    try {
      const people = shownIn(mine.geo, shape), was = await lookAt(run, kit.files[shape], shape, kit.len, people, dir, `${shape}-1`, spent, ask);
      out.before[shape] = was.score;
      if (was.score.person) out.notes.push(`${shape}: may show the wrong person`);
      if (!needsFix(was.score)) return;
      const way = await timed(spent, `${shape} find heads`, () => betterWay(mine, shape, was));
      if (typeof way === "string") { out.notes.push(`${shape}: ${way}`); return; }
      const file = path.join(dir, `${shape}-again.mp4`);
      if (spent.over) return;
      await timed(spent, `${shape} draw`, () => kit.draw(shape, file, way.geo, way.style));
      // The same seconds as before, so the two can be compared.
      const bad = (t: number) => { const s = was.seen.find((k) => k.t === t)?.still; return s ? worst(s, "cut") + worst(s, "words") : 0; };
      const now = await lookAt(run, file, shape, kit.len, people, dir, `${shape}-2`, spent, ask, { times: was.seen.map((k) => k.t), close: [...was.score.at].sort((a, b) => bad(b) - bad(a)) });
      out.after[shape] = now.score;
      if (isBetter(now.score, was.score)) { out.better.push(shape); out.files[shape] = file; out.ways[shape] = way; }
      out.notes.push(`${shape}: ${way.did.join(", ")}, ${out.better.includes(shape) ? "better" : "no better, first one kept"}`);
    } catch (err) { out.notes.push(`${shape}: ${(err as Error).message.slice(0, 160)}`); out.stop ??= (err as Error).message.slice(0, 200); }
  }));
  for (const shape of missing(out.before)) { out.before[shape]!.person = true; out.notes.push(`${shape}: shows nobody, and another shape does`); }
  return out;
}

export type Which = { clipId: number } | { recordingId: number; startSec: number; endSec: number };
export type Started = { mode?: "off" | "watch" | "fix"; clipId?: number; claim?: string; look?: string };
/** One clip at a time, whatever is being made: looking is never what a busy hour waits for. */
let line: Promise<unknown> = Promise.resolve();
/**
 * After the clip is in. started: an admin asked for this one, and nothing is ever put in. edited: the podcaster just changed it, so we
 * may look but never touch it.
 */
export function checkClip(api: Api, run: Run, which: Which, kit: Kit, opts: { edited?: boolean; started?: Started; /** Too late to begin after this: a job with many clips isn't held up. */ until?: number } = {}, ask: Ask = askClaude, maxMs = MAX_MS): Promise<void> {
  const mine = line.then(async () => {
    let s: Started | null = null;
    const spent: Spent = { costUsd: 0, asks: 0 };
    try {
      if (opts.until && Date.now() > opts.until) return;
      s = opts.started ?? (await api<Started>("POST", "/api/agent/clip-checks/start", { ...which, ...(opts.edited ? { edited: true } : {}) }));
      if (!s?.clipId || (s.mode !== "watch" && s.mode !== "fix")) return;
      const t0 = Date.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const far = blank(), whole = await Promise.race([checkKit(kit, run, spent, ask, far), new Promise<null>((ok) => { timer = setTimeout(() => ok(null), maxMs); })]).finally(() => clearTimeout(timer));
      // Out of time: nothing more is asked, and what we have by now is still written down.
      spent.over = !whole;
      if (!whole) for (const [what, t] of spent.open ?? []) (spent.steps ??= []).push(`${what} NOT DONE after ${took(t)}`);
      const late = `took more than ${Math.round(maxMs / 1000)} seconds`;
      if (!whole && !Object.keys(far.before).length) throw new Error(`${late}; the clip stays as it is`);
      const r: Report = whole ?? { ...far, before: { ...far.before }, after: { ...far.after }, better: [...far.better], files: { ...far.files }, ways: { ...far.ways }, notes: [...far.notes, `${late}, so not all of it was done`], stop: `${late}; what was done by then is kept` };
      const urls: Partial<Record<Shape, string>> = {}, kept: Partial<Record<Shape, Kept & { auto?: unknown; pair?: number[] }>> = {};
      if (s.mode === "fix") for (const shape of r.better) {
        urls[shape] = await kit.upload(r.files[shape]!);
        const way = r.ways[shape], more = way && (await kit.keep?.(shape, way.geo).catch(() => null));
        if (way && more) kept[shape] = { ...keptOf(way, kit.style, more.src), ...(more.auto ? { auto: more.auto } : {}), ...(more.pair ? { pair: more.pair } : {}) };
      }
      const ms = Date.now() - t0, got = await api<{ put?: string[] }>("POST", `/api/agent/clip-checks/${s.clipId}/done`, { claim: s.claim, look: s.look, ms, ...spentOn(spent), before: r.before, after: r.after, better: r.better, note: r.notes.join("; "), ...(r.stop ? { error: r.stop } : {}), urls, kept });
      console.log(`[check ${s.clipId}] ${s.mode}, ${(ms / 1000).toFixed(1)}s, $${spent.costUsd.toFixed(4)}: ${r.notes.join("; ") || "all clear"}${got?.put?.length ? `; put in: ${got.put.join(", ")}` : ""}`);
    } catch (err) {
      const why = (err as Error).message.slice(0, 200);
      console.warn(`[check${s?.clipId ? ` ${s.clipId}` : ""}] ${why}`);
      if (s?.clipId && s.claim) await api("POST", `/api/agent/clip-checks/${s.clipId}/failed`, { claim: s.claim, error: why, ...spentOn(spent) }).catch(() => {});
    }
  });
  line = mine;
  return mine;
}

/** A finished clip an admin named: only its files are looked at. */
type LookJob = { clipId: number; claim: string; look: string; len: number; files: Partial<Record<Shape, string>>; people: Partial<Record<Shape, number>> };
async function lookOnly(api: Api, run: Run, job: LookJob, ask: Ask): Promise<void> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `check-${job.clipId}-`)), spent: Spent = { costUsd: 0, asks: 0 }, t0 = Date.now(), before: Partial<Record<Shape, Score>> = {}, notes: string[] = [];
  let stop = "";
  try {
    for (const [shape, url] of Object.entries(job.files) as [Shape, string][]) {
      try { const l = await lookAt(run, url, shape, job.len, job.people[shape] ?? 1, dir, shape, spent, ask); before[shape] = l.score; if (l.score.person) notes.push(`${shape}: may show the wrong person`); }
      catch (err) { stop ||= (err as Error).message.slice(0, 200); notes.push(`${shape}: ${(err as Error).message.slice(0, 160)}`); }
    }
    for (const shape of missing(before)) { before[shape]!.person = true; notes.push(`${shape}: shows nobody, and another shape does`); }
    await api("POST", `/api/agent/clip-checks/${job.clipId}/done`, { claim: job.claim, look: job.look, ms: Date.now() - t0, ...spentOn(spent), before, after: {}, better: [], note: notes.join("; "), ...(stop ? { error: stop } : {}), urls: {} });
  } catch (err) { await api("POST", `/api/agent/clip-checks/${job.clipId}/failed`, { claim: job.claim, error: (err as Error).message.slice(0, 200), ...spentOn(spent) }).catch(() => {}); }
  finally { await fs.rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

/** The clips an admin named, one at a time. tryOut: makes that clip again here to see what the check would do with it; nothing is kept. */
export async function checkLane(api: Api, run: Run, tryOut: (job: unknown, started: Started) => Promise<void>, ask: Ask = askClaude): Promise<void> {
  for (;;) {
    try {
      for (;;) {
        const { look, job, started } = await api<{ look?: LookJob; job?: unknown; started?: Started }>("POST", "/api/agent/clip-checks/claim", {});
        if (look) await lookOnly(api, run, look, ask);
        else if (job && started) await tryOut(job, { ...started, mode: "watch" });
        else break;
      }
    } catch (err) { console.error("[check] poll failed:", (err as Error).message); }
    await new Promise((r) => setTimeout(r, 60_000));
  }
}
