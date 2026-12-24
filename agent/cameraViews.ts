// A clip that switches between cameras (Andrew, 24 Dec 2026): which stretches are the same camera, where each one begins and ends to
// the frame, and which of them we've met before. Our own arithmetic on tiny pictures, so it costs nothing. Rules only: no files, no
// network, and nothing here from outside agent/, so the clip maker, the server and the tests all use the same ones.
// Not sure means the clip is made the way it is today, never a guess.

/** A picture at 32 by 18, three colours a point. */
export const PRINT = { w: 32, h: 18, size: 32 * 18 * 3 };
/** Looked at this many seconds apart, a change this big may be a cut, a fade, or somebody moving: which one is settled afterwards. */
const STEP = 0.27, JUMP = 10;
/** Shorter than this and never seen elsewhere in the clip: a flash, not a camera. */
const FLASH = 0.5;
export const MOST_VIEWS = 6;

export type View = { /** What it looks like when nobody is moving. */ print: Uint8Array };
/** Frames of the clip: from is the first one, to is one past the last. */
export type Shot = { from: number; to: number; view: number };
/** one: a single camera. many: more views than anybody would place. close: two that can't be told apart for certain. moves: a camera that pans or zooms. short: nothing to go by. */
export type NoViews = "one" | "many" | "close" | "moves" | "short";
export type Views = { views: View[]; shots: Shot[] } | { why: NoViews };

export function gapOf(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let n = 0;
  for (let i = 0; i < PRINT.size; i++) n += Math.abs(a[i] - b[i]);
  return n / PRINT.size;
}
/** Somewhere with something to see: an edge, not a plain wall or the dark, which look alike in any room. */
function detail(a: ArrayLike<number>, x: number, y: number): boolean {
  const p = (y * PRINT.w + x) * 3, far = (q: number) => Math.max(Math.abs(a[p] - a[q]), Math.abs(a[p + 1] - a[q + 1]), Math.abs(a[p + 2] - a[q + 2])) >= 10;
  return (x + 1 < PRINT.w && far(p + 3)) || (y + 1 < PRINT.h && far(p + PRINT.w * 3));
}
/** How much of what there is to see is the same in both: the room stays where it is while somebody moves in front of it. Null: hardly anything to see. */
function alike(a: ArrayLike<number>, b: ArrayLike<number>): number | null {
  let all = 0, same = 0;
  for (let y = 0; y < PRINT.h; y++) for (let x = 0; x < PRINT.w; x++) if (detail(a, x, y) || detail(b, x, y)) {
    const p = (y * PRINT.w + x) * 3; all++;
    if (Math.abs(a[p] - b[p]) < 12 && Math.abs(a[p + 1] - b[p + 1]) < 12 && Math.abs(a[p + 2] - b[p + 2]) < 12) same++;
  }
  return all < PRINT.w * PRINT.h * 0.08 ? null : same / all;
}
/**
 * One camera or two? Measured on a real clip: a camera against itself is 2 to 4 apart, up to 13 while somebody leans across it with 7 in 10
 * points still in place; two cameras are 90 apart, with 3 in 100 in place. What's in between isn't settled either way.
 */
export function cameraOf(a: ArrayLike<number>, b: ArrayLike<number>): "same" | "other" | "unsure" {
  const gap = gapOf(a, b), still = alike(a, b);
  if (gap <= 6 || (gap <= 20 && still !== null && still >= 0.55)) return "same";
  return gap >= 18 && (still === null || still <= 0.35) ? "other" : "unsure";
}
/** The middle value of every point over some frames: whoever moves drops out of it. At most 41 of them, spread evenly. */
function usual(at: (i: number) => Uint8Array, from: number, to: number): Uint8Array {
  const n = Math.min(41, to - from), some = Array.from({ length: n }, (_, k) => at(from + Math.floor(((k + 0.5) * (to - from)) / n))), out = new Uint8Array(PRINT.size), v = new Array<number>(n);
  for (let p = 0; p < PRINT.size; p++) { for (let k = 0; k < n; k++) v[k] = some[k][p]; v.sort((a, b) => a - b); out[p] = v[n >> 1]; }
  return out;
}

/** The cameras in a clip. frames: every frame of it at PRINT's size, one after the other. */
export function viewsIn(frames: Uint8Array, fps: number): Views {
  const n = Math.floor(frames.length / PRINT.size), step = Math.max(2, Math.round(STEP * fps)), at = (i: number) => frames.subarray(i * PRINT.size, (i + 1) * PRINT.size);
  if (!(fps > 0) || n < step * 4) return { why: "short" };
  // The quiet stretches between big changes.
  const quiet: { from: number; to: number }[] = []; let start = 0;
  for (let i = 0; i + step < n; i++) if (gapOf(at(i), at(i + step)) > JUMP) { if (i + 1 - start >= step) quiet.push({ from: start, to: i + 1 }); start = i + step; }
  if (n - start >= step) quiet.push({ from: start, to: n });
  if (!quiet.length) return { why: "moves" };
  // Alike is the same camera. The longest first, so a view is known by its best stretch and not by somebody passing through.
  const known = quiet.map((q) => ({ ...q, print: usual(at, q.from, q.to), view: -1 })), views: View[] = [], unsure: typeof known = [];
  for (const q of [...known].sort((a, b) => b.to - b.from - (a.to - a.from))) {
    // It looks different at its end than at its start: the camera itself is moving, or a fade too slow to see.
    const second = Math.min(Math.round(fps), (q.to - q.from) >> 1);
    if (q.to - q.from >= 3 * second && cameraOf(usual(at, q.from, q.from + second), usual(at, q.to - second, q.to)) !== "same") return { why: "moves" };
    const is = views.map((v) => cameraOf(v.print, q.print)), mine = is.flatMap((x, i) => (x === "same" ? [i] : []));
    if (mine.length === 1) { q.view = mine[0]; continue; }
    // Not one we know. Too short to be sure of: whatever is before it goes on through it, as today.
    if (q.to - q.from < FLASH * fps) continue;
    if (mine.length || is.includes("unsure")) { unsure.push(q); continue; }
    q.view = views.push({ print: q.print }) - 1;
    if (views.length > MOST_VIEWS) return { why: "many" };
  }
  const sure = known.filter((q) => q.view >= 0), shots: Shot[] = [];
  // For a moment we couldn't tell, with the same camera before and after it: somebody moved. Anywhere else it's anybody's guess.
  for (const q of unsure) {
    const before = [...sure].reverse().find((s) => s.to <= q.from), after = sure.find((s) => s.from >= q.to);
    if (!before || !after || before.view !== after.view || q.to - q.from > 4 * fps) return { why: "close" };
  }
  for (const q of sure) {
    const last = shots[shots.length - 1];
    if (!last) shots.push({ from: 0, to: n, view: q.view });
    else if (last.view !== q.view) {
      const before = sure[sure.indexOf(q) - 1], cut = cutAt(at, before.to - step, q.from + step, views[last.view].print, views[q.view].print);
      if (cut <= last.from) return { why: "close" };
      last.to = cut; shots.push({ from: cut, to: n, view: q.view });
    }
  }
  if (views.length < 2 || shots.length < 2) return { why: "one" };
  // The very first and last frames: a cut that close to the end is too short a stretch to be found above, and one wrong frame shows.
  const reach = Math.min(n, step * 3), theirs = (i: number, own: number) => views.findIndex((v, k) => k !== own && cameraOf(v.print, at(i)) === "same" && gapOf(v.print, at(i)) < gapOf(views[own].print, at(i)));
  const early = theirs(0, shots[0].view), late = theirs(n - 1, shots[shots.length - 1].view);
  if (early >= 0) { const c = cutAt(at, 0, Math.min(reach, shots[0].to), views[early].print, views[shots[0].view].print); if (c < shots[0].to) { shots[0].from = c; shots.unshift({ from: 0, to: c, view: early }); } }
  if (late >= 0) { const last = shots[shots.length - 1], c = cutAt(at, Math.max(n - reach, last.from), n, views[last.view].print, views[late].print); if (c > last.from && c < n) { last.to = c; shots.push({ from: c, to: n, view: late }); } }
  // Both sides of every cut have to look like their own camera.
  for (let k = 1; k < shots.length; k++) {
    const c = shots[k].from, a = views[shots[k - 1].view].print, b = views[shots[k].view].print;
    if (gapOf(at(c - 1), a) > gapOf(at(c - 1), b) || gapOf(at(c), b) > gapOf(at(c), a)) return { why: "close" };
  }
  return { views, shots };
}

/** The first frame that belongs to the second camera: every frame goes to the one it's more like. In a fade that's its middle. */
function cutAt(at: (i: number) => Uint8Array, from: number, to: number, a: Uint8Array, b: Uint8Array): number {
  let best = from, most = -Infinity, sum = 0;
  for (let i = from; i < to; i++) { sum += gapOf(at(i), b) - gapOf(at(i), a); if (sum > most) { most = sum; best = i + 1; } }
  return best;
}

/** Which of the views we had each of these is, by what it looks like and never by its order. null: a new one. "close": it can't be told, so nothing is matched. */
export function sameViews(had: ArrayLike<number>[], now: ArrayLike<number>[]): (number | null)[] | "close" {
  const out = now.map((p) => {
    const is = had.map((h) => cameraOf(h, p)), mine = is.flatMap((x, i) => (x === "same" ? [i] : []));
    return mine.length === 1 ? mine[0] : mine.length || is.includes("unsure") ? -1 : null;
  });
  const taken = out.filter((i) => i !== null);
  return out.includes(-1) || new Set(taken).size !== taken.length ? "close" : out;
}

type Box = { x: number; y: number; w: number; h: number };
/** The air over the hair, as a share of the picture's height, and how much closer than today we ever go. */
const AIR = 0.07, CLOSER = 1.5;
/**
 * One camera's own framing, a little closer: today's cut, with the empty wall over the head taken off. The bottom edge stays where it
 * is, so the shoulders do too. looks: where the head was, hair to chin, each time we looked. Fewer than two, or they don't agree: today's
 * cut. Only ever closer, never past the picture's edge, and the head whole wherever it was seen.
 */
export function comeCloser(today: Box, looks: (Box | null)[], pic: Box): Box {
  const seen = looks.filter((b): b is Box => !!b && b.w > 0 && b.h > 0);
  if (seen.length < 2 || seen.length < looks.length * 0.6) return today;
  const mid = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1], w = mid(seen.map((b) => b.w)), h = mid(seen.map((b) => b.h)), cx = mid(seen.map((b) => b.x + b.w / 2)), cy = mid(seen.map((b) => b.y + b.h / 2));
  if (seen.some((b) => Math.abs(b.x + b.w / 2 - cx) > w * 0.75 || Math.abs(b.y + b.h / 2 - cy) > h * 0.4 || b.h > h * 1.35 || b.h < h / 1.35)) return today;
  const x0 = Math.min(...seen.map((b) => b.x)), x1 = Math.max(...seen.map((b) => b.x + b.w)), y0 = Math.min(...seen.map((b) => b.y)), y1 = Math.max(...seen.map((b) => b.y + b.h)), foot = today.y + today.h, aspect = today.w / today.h;
  // Already cut into today, or at the edge: not ours to make tighter.
  if (y0 <= today.y || y1 >= foot || x0 <= today.x || x1 >= today.x + today.w) return today;
  const tall = Math.max((foot - y0) / (1 - AIR), today.h / CLOSER, (y1 - y0) / 0.7, (x1 - x0) / (aspect * 0.8));
  if (tall >= today.h * 0.97) return today;
  const wide = tall * aspect, inside = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  return { x: inside((x0 + x1) / 2 - wide / 2, Math.max(pic.x, x1 - wide), Math.min(pic.x + pic.w - wide, x0)), y: inside(y0 - tall * AIR, pic.y, Math.min(pic.y + pic.h, foot) - tall), w: wide, h: tall };
}
