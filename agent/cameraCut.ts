// A clip that switches between cameras, for the clip maker (Andrew's yes, 24 Dec 2026): find the cameras, frame each one once, and say
// which frames of the clip each is on for. The rules are in cameraViews.ts. Off unless the site says it's on for this account.
// Anything we aren't sure of, and there's nothing here to draw with: the clip is made the way it is today.
import { promises as fs } from "node:fs";
import path from "node:path";
import { comeCloser, sameViews, viewsIn, type NoViews } from "./cameraViews.js";
import { asFrame, setCrop, type SetFrame } from "./pairFrame.js";

type Box = { x: number; y: number; w: number; h: number };
type Tall = "vertical" | "square";
/** Every clip like this is drawn at this rate, so a frame here is the same frame there. */
export const FPS = 30;
/** Longer than this isn't a clip, and its frames are a lot to hold. */
const LONGEST = 600;
/** What's cut from the recording. usual: as today, with room added over the head when the camera left none. */
export type Cut = { crop: Box; usual?: true; theirs?: { foot: number } };
/** One camera: the frames of the clip it's on for (the last one not included), who we framed in it, and how. */
export type Cam = { on: [number, number][]; focus: Box | null } & Record<Tall, Cut>;
export type Known = { on?: unknown; closer?: unknown; known?: { id: string; print: string }[]; places?: Partial<Record<Tall, Record<string, SetFrame>>> };

export type Ask = {
  run: (cmd: string, args: string[]) => Promise<string>; source: string; from: number; len: number; whole: Box; src: { w: number; h: number }; dir: string;
  /** Who we framed, and when in the clip, as it's done today. */ framed: { from: number; to: number; focus: Box | null }[];
  /** Whoever is speaking, and one person's head, `t` seconds into the clip. */ speaker: (t: number) => Promise<Box | null>; headAt: (t: number) => Promise<Box | null>;
  /** Today's cut for this person, or for nobody. */ usual: (focus: Box | null, aspect: number) => { crop: Box; room: boolean };
  aspects: Record<Tall, number>; site: Known;
  /** Seconds into the recording where this file starts. */ offset: number;
  /** A clip made for the first time, or one that was already framed closer. An older clip keeps the framing it has. */ closer: boolean;
};
/** draw: what to draw with, or null for today's way. save: what to tell the site once the clip is in; [] is one camera, null is nothing. */
export type Answer = { draw: Cam[] | null; save: unknown[] | null; why?: NoViews | "unmatched" | "long" };

/** Moments spread over all the time a camera is on, clear of the cuts. */
export function moments(on: [number, number][], parts: number[]): number[] {
  const all = on.reduce((n, [a, b]) => n + b - a, 0);
  return parts.map((p) => {
    let left = p * all;
    for (const [a, b] of on) { if (left <= b - a) { const air = Math.min(0.3, (b - a) / 3); return Math.min(b - air, Math.max(a + air, a + left)); } left -= b - a; }
    return on[on.length - 1][0];
  });
}
/** Who today's look framed on this camera: the longest one that was looked for while it was on. A look that ran over a cut is about somebody else. */
export function framedOn(on: [number, number][], framed: Ask["framed"]): Box | null {
  const share = (s: Ask["framed"][number]) => on.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, s.to) - Math.max(a, s.from)), 0) / Math.max(0.01, s.to - s.from);
  return framed.filter((s) => s.focus && share(s) >= 0.9).sort((a, b) => b.to - b.from - (a.to - a.from))[0]?.focus ?? null;
}

export async function camerasIn(a: Ask): Promise<Answer> {
  if (!(a.len > 0) || a.len > LONGEST) return { draw: null, save: null, why: "long" };
  const raw = path.join(a.dir, "cameras.rgb"), w = a.whole;
  await a.run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-ss", String(a.from), "-t", a.len.toFixed(2), "-i", a.source, "-an", "-vf", `fps=${FPS},crop=${Math.floor(w.w / 2) * 2}:${Math.floor(w.h / 2) * 2}:${Math.round(w.x)}:${Math.round(w.y)},scale=32:18:flags=area,format=rgb24`, "-f", "rawvideo", raw]);
  const found = viewsIn(new Uint8Array(await fs.readFile(raw)), FPS);
  await fs.rm(raw, { force: true });
  if ("why" in found) return { draw: null, save: found.why === "one" ? [] : null, why: found.why };
  const known = a.site.known ?? [], prints = found.views.map((v) => v.print), match = sameViews(known.map((k) => new Uint8Array(Buffer.from(k.print, "base64"))), prints);
  if (match === "close") return { draw: null, save: null, why: "unmatched" };
  let placed = false;
  const cams = await Promise.all(found.views.map(async (v, i) => {
    const on = found.shots.filter((s) => s.view === i).map((s): [number, number] => [s.from, s.to]), sec = on.map(([x, y]): [number, number] => [x / FPS, y / FPS]), longest = sec.reduce((x, y) => (y[1] - y[0] > x[1] - x[0] ? y : x)), id = match[i] === null ? null : known[match[i]!].id;
    const focus = framedOn(sec, a.framed) ?? (await a.speaker((longest[0] + longest[1]) / 2)), looks = a.closer && focus ? await Promise.all(moments(sec, [0.15, 0.5, 0.85]).map(a.headAt)) : [], auto: Partial<Record<Tall, SetFrame>> = {}, cut = {} as Record<Tall, Cut>;
    // Somebody else's head isn't theirs.
    const theirs = looks.map((b) => (b && focus && b.x + b.w / 2 > focus.x - focus.w * 0.25 && b.x + b.w / 2 < focus.x + focus.w * 1.25 && b.y + b.h / 2 > focus.y - focus.h * 0.25 && b.y + b.h / 2 < focus.y + focus.h ? b : null));
    for (const shape of ["vertical", "square"] as const) {
      const now = a.usual(focus, a.aspects[shape]), crop = now.room ? now.crop : comeCloser(now.crop, theirs, w), set = id ? a.site.places?.[shape]?.[id] : undefined;
      auto[shape] = asFrame(crop, a.src);
      cut[shape] = set ? { crop: setCrop(set, w, a.aspects[shape], a.src), theirs: { foot: (set.foot ?? 0) * a.src.h } } : crop === now.crop ? { crop, usual: true } : { crop };
      if (set) placed = true;
    }
    return { cam: { on, focus, ...cut } satisfies Cam, save: { at: a.offset + (longest[0] + longest[1]) / 2, on: sec.map(([x, y]) => [a.offset + x, a.offset + y]), auto, print: Buffer.from(v.print).toString("base64") } };
  }));
  return { draw: a.closer || placed ? cams.map((c) => c.cam) : null, save: cams.map((c) => c.save) };
}

/** The frames a camera is on for, as ffmpeg asks it. */
export const whenOn = (on: [number, number][]): string => on.map(([a, b]) => `between(n,${a},${b - 1})`).join("+");
