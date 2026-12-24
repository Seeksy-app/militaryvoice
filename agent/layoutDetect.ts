// Two people on screen, from one frame (19 Nov 2026). Conservative on purpose: "ok" only for exactly two equal panels
// side by side with a thin dark divider between them and a live picture in each. Anything else (one person, three or
// more panels, a shared screen, a dark room) is "not sure", and the worker suggests nothing.
// Pure functions on a grey frame, so they can be tested without a video.

export type FrameAnalysis =
  | { ok: true; left: number; right: number; top: number; bottom: number; divider: number }
  | { ok: false; why: string };

const DARK = 28; // a divider or border pixel, on 0..255
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

export function analyzeFrame(gray: Uint8Array, w: number, h: number): FrameAnalysis {
  const px = (x: number, y: number) => gray[y * w + x];
  // The real picture: rows and columns that aren't a black border.
  const rowMean = Array.from({ length: h }, (_, y) => mean(Array.from({ length: w }, (_, x) => px(x, y))));
  let top = 0, bottom = h - 1;
  while (top < h && rowMean[top] < 10) top++;
  while (bottom > top && rowMean[bottom] < 10) bottom--;
  if (bottom - top < h * 0.4) return { ok: false, why: "no picture" };
  const colMean = Array.from({ length: w }, (_, x) => mean(Array.from({ length: bottom - top + 1 }, (_, i) => px(x, top + i))));
  let left = 0, right = w - 1;
  while (left < w && colMean[left] < 10) left++;
  while (right > left && colMean[right] < 10) right--;
  const cw = right - left + 1, ch = bottom - top + 1;
  if (cw < w * 0.6) return { ok: false, why: "narrow picture" };

  // How much of each column is dark, across the picture's height.
  const darkFrac = Array.from({ length: w }, (_, x) => {
    let n = 0;
    for (let y = top; y <= bottom; y++) if (px(x, y) < DARK) n++;
    return n / ch;
  });
  const isLine = (x: number) => darkFrac[x] >= 0.92 && (x - 6 < left || darkFrac[x - 6] < 0.4) && (x + 6 > right || darkFrac[x + 6] < 0.4);

  // One divider, near the middle.
  const lo = Math.floor(left + cw * 0.42), hi = Math.ceil(left + cw * 0.58);
  const mids: number[] = [];
  for (let x = lo; x <= hi; x++) if (isLine(x)) mids.push(x);
  if (!mids.length) return { ok: false, why: "no divider in the middle" };
  const divider = Math.round(mean(mids));

  // No other divider anywhere: that would be three or more panels.
  for (let x = left + Math.ceil(cw * 0.04); x <= right - Math.ceil(cw * 0.04); x++) {
    if (Math.abs(x - divider) > Math.max(8, cw * 0.03) && isLine(x)) return { ok: false, why: "more than two panels" };
  }

  // A live picture on each side: not flat, not black.
  const alive = (x0: number, x1: number) => {
    const vals: number[] = [];
    for (let y = top; y <= bottom; y += 3) for (let x = x0; x <= x1; x += 3) vals.push(px(x, y));
    const m = mean(vals);
    const sd = Math.sqrt(mean(vals.map((v) => (v - m) ** 2)));
    return m > 35 && sd > 18;
  };
  if (!alive(left + 4, divider - 6) || !alive(divider + 6, right - 4)) return { ok: false, why: "a panel is dark or flat" };

  // The panels are about the same size.
  const lw = divider - left, rw = right - divider;
  if (Math.min(lw, rw) / Math.max(lw, rw) < 0.82) return { ok: false, why: "panels are unequal" };
  return { ok: true, left, right, top, bottom, divider };
}

// ── Our own studio's picture (24 Nov 2026, Riccoh's recording 474) ──
// A MilitaryVoices studio room records two framed tiles on a flat background (the room's colour), each with the person's
// name card in its lower corner. analyzeFrame looks for two panels filling the frame with a dark divider, so it never saw
// these, and the vertical clips cropped to one face. findTiles finds the two tiles themselves, whole, name cards included.
export type Tile = { x: number; y: number; w: number; h: number };
/** edges: found by their outlines, not against one flat colour, so whoever asks should see them move too (studioTiles). */
export type TileAnalysis = { ok: true; left: Tile; right: Tile; edges?: true } | { ok: false; why: string };

/** Two framed tiles side by side, from one RGB frame (3 bytes a pixel): on one flat colour, else on a fade or a picture. Boxes are in frame pixels. */
export function findTiles(rgb: Uint8Array, w: number, h: number): TileAnalysis {
  const flat = onFlat(rgb, w, h), found = byEdges(rgb, w, h) ?? byEdges(rgb, w, h, true) ?? byEdges(rgb, w, h, true, FAINT);
  const lines: TileAnalysis | null = found?.ok && ourStage(rgb, w, h, found.left, found.right) ? { ok: true, left: found.left, right: found.right } : found;
  if (!flat.ok) return lines ?? flat;
  // Both ways found the same two, but the flat way ended one early or late (a white name card on a light background, or a
  // fade): the outlines have the whole of them. A pixel or two apart, nothing changes.
  const near = (a: Tile, b: Tile) => [a.x - b.x, a.y - b.y, a.x + a.w - b.x - b.w, a.y + a.h - b.y - b.h].every((d) => Math.abs(d) <= w * 0.012);
  const same = (a: Tile, b: Tile) => {
    const x = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), y = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return x > 0 && y > 0 && x * y >= 0.8 * Math.min(a.w * a.h, b.w * b.h);
  };
  if (lines?.ok && !(near(flat.left, lines.left) && near(flat.right, lines.right)) && same(flat.left, lines.left) && same(flat.right, lines.right)) return { ok: true, left: lines.left, right: lines.right };
  // One much shorter than the other and off to one end of it: part of a row of four, not two people. (An upright phone is
  // shorter too, but it sits in the middle.)
  const [a, b] = [flat.left, flat.right], tall = Math.max(a.h, b.h);
  if (Math.min(a.h, b.h) < tall * 0.82 && Math.abs(a.y + a.h / 2 - b.y - b.h / 2) > tall * 0.15) return { ok: false, why: "tiles don't line up" };
  return flat;
}

/**
 * On a fade or a picture (Andrew's bigger boxes, 23 Dec 2026) no colour says what's behind, so the tiles are found by their
 * outlines: two boxes of one size, side by side, level with each other, with all eight sides straight and ending where the
 * box does. A window frame, a spreadsheet or a shelf has lines that run on past the corners, so it isn't taken for two people.
 *
 * dark (24 Dec 2026): near-black hair, clothes or a dark room on a dark background hide part of an outline, so less of it is
 * asked for. Only when the two boxes sit on one plain colour all the way round, as our studio draws them.
 */
function byEdges(rgb: Uint8Array, w: number, h: number, dark = false, least = 12): TileAnalysis | null {
  const step = (i: number, j: number) => Math.max(Math.abs(rgb[i] - rgb[j]), Math.abs(rgb[i + 1] - rgb[j + 1]), Math.abs(rgb[i + 2] - rgb[j + 2])) > least;
  // Running counts of "the picture changes here", down each column and along each row, so any side is one subtraction.
  const down = new Uint16Array(w * (h + 1)), along = new Uint16Array((w + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3;
    down[(y + 1) * w + x] = down[y * w + x] + (x > 0 && x < w - 1 && step(i - 3, i + 3) ? 1 : 0);
    along[y * (w + 1) + x + 1] = along[y * (w + 1) + x] + (y > 0 && y < h - 1 && step(i - w * 3, i + w * 3) ? 1 : 0);
  }
  /** How much of a side from a to b has a change across it (0 to 1), the best of the lines right beside it. */
  const col = (x: number, a: number, b: number) => { let m = 0; for (let k = Math.max(0, x - 1); k <= Math.min(w - 1, x + 1); k++) m = Math.max(m, down[(b + 1) * w + k] - down[a * w + k]); return b >= a ? m / (b - a + 1) : 0; };
  const row = (y: number, a: number, b: number) => { let m = 0; for (let k = Math.max(0, y - 1); k <= Math.min(h - 1, y + 1); k++) m = Math.max(m, along[k * (w + 1) + b + 1] - along[k * (w + 1) + a]); return b >= a ? m / (b - a + 1) : 0; };
  // Upright lines across the middle of the frame: the only places a tile's side can be.
  const y0 = Math.round(h * 0.4), y1 = Math.round(h * 0.6);
  const at = Array.from({ length: w }, (_, x) => (down[(y1 + 1) * w + x] - down[y0 * w + x]) / (y1 - y0 + 1));
  // With a thin gap the side of one box and the side of the next run together into one thick line: both its ends count.
  const is = (x: number) => (at[x] ?? 0) >= SIDE;
  let lines = at.map((v, x) => ({ v, x })).filter(({ v, x }) => is(x) && ((v >= (at[x - 1] ?? 0) && v > (at[x + 1] ?? 0)) || (dark && is(x - 1) !== is(x + 1) && (is(x - 1) ? is(x - 2) && is(x - 3) : is(x + 2) && is(x + 3)))));
  if (lines.length > 60) lines = lines.sort((a, b) => b.v - a.v).slice(0, 60).sort((a, b) => a.x - b.x);
  let best: { score: number; l: Tile; r: Tile } | null = null;
  for (const { x: la } of lines) for (const { x: lb } of lines) {
    const lw = lb - la;
    if (lw < w * 0.2 || lw > w * 0.5) continue;
    for (const { x: ra } of lines) {
      if (ra - lb < w * 0.006 || ra - lb > w * 0.12) continue;
      for (const { x: rb } of lines) {
        const rw = rb - ra;
        if (Math.abs(rw - lw) > Math.max(3, w * 0.008)) continue;
        const inset = Math.round(lw * 0.06); // rounded corners
        // The top and bottom both boxes share. One of the two may be faint: a dark jacket on a dark background.
        const both = (k: number) => { const l = row(k, la + inset, lb - inset), r = row(k, ra + inset, rb - inset); return { lo: Math.min(l, r), hi: Math.max(l, r) }; };
        // Of lines as good as each other, the one inside: never a sliver of the background in somebody's picture.
        const level = (from: number, to: number, last: boolean) => {
          let y = -1, v = 0;
          for (let k = from; k <= to; k++) { const s = both(k); if (s.hi >= SIDE && s.lo + s.hi > v) { v = s.lo + s.hi; y = k; } }
          for (const top = y; last && y >= 0 && y < Math.min(to, top + 3);) { const s = both(y + 1); if (s.lo + s.hi < v - 0.02) break; y++; }
          return { y, v: v / 2, lo: y < 0 ? 0 : both(y).lo };
        };
        // Both in black on a dark background: little of the bottom line shows. Then it's where all four sides stop, at the corners.
        const corners = (from: number, to: number) => {
          for (let k = to; k >= from; k--) if (both(k).lo >= 0.25 && [la, lb, ra, rb].every((x) => col(x, k - 14, k - 2) >= 0.8 && col(x, k + 3, Math.min(h - 2, k + 14)) <= 0.2)) return { y: k, v: SIDE, lo: SIDE };
          return { y: -1, v: 0, lo: 0 };
        };
        const t = level(1, Math.round(h * 0.42), true);
        let b = level(Math.round(h * 0.58), h - 2, false);
        if (b.y < 0 && dark) b = corners(Math.round(h * 0.58), h - 6);
        if (t.y < 0 || b.y < 0 || b.y - t.y < h * 0.25) continue;
        const iy = Math.round((b.y - t.y) * 0.06), sides = [la, lb, ra, rb].map((x) => col(x, t.y + iy, b.y - iy));
        if ([...sides, t.lo, b.lo].filter((v) => v < SIDE).length > 1) continue;
        const score = (sides.reduce((x, y) => x + y, 0) / 4 + (t.v + b.v) / 2) / 2;
        if (score < LOOKS || (best && score <= best.score)) continue;
        // Three or four people: another box the same gap away, or a line right across both boxes.
        const gap = ra - lb;
        const third = [la - gap - lw, rb + gap + rw, ...(gap >= w * 0.0125 ? [la - gap, rb + gap] : [])];
        if (third.some((x) => x > 2 && x < w - 3 && col(x, t.y + iy, b.y - iy) >= SIDE)) continue;
        let split = 0;
        for (let k = t.y + 2 * iy; k <= b.y - 2 * iy && !split; k++) { const s = both(k); if (s.lo >= 0.8 || (s.hi >= 0.95 && s.lo >= 0.4)) split = k; }
        if (split) continue;
        // A side is where the top and the bottom end, not a stripe on somebody's shirt or the next box along.
        const foot = b.y, runsOn = (a: number, b: number) => b - a >= 2 && row(t.y, a, b) >= 0.8 && row(foot, a, b) >= 0.8;
        if (runsOn(Math.max(1, la - 12), la - 3) || runsOn(rb + 3, Math.min(w - 2, rb + 12)) || runsOn(lb + 2, ra - 2)) continue;
        // Past the corners the lines stop. A photo behind can happen to have an edge or two there, a window or a table has them all round.
        const goes = (v: number, len: number) => len >= 5 && v >= 0.6;
        const up = [la, lb, ra, rb].flatMap((x) => [goes(col(x, 1, t.y - 3), t.y - 3), goes(col(x, b.y + 3, h - 2), h - 4 - b.y)]).filter(Boolean).length;
        const across = [t.y, b.y].flatMap((y) => [goes(row(y, 1, la - 3), la - 3), goes(row(y, rb + 3, w - 2), w - 4 - rb)]).filter(Boolean).length;
        if (up > 3 || across > 2 || up + across > 4) continue;
        const l = { x: la, y: t.y, w: lw - 1, h: b.y - t.y }, r = { x: ra, y: t.y, w: rw - 1, h: b.y - t.y };
        if (dark && !plainRound(rgb, w, h, l, r)) continue;
        best = { score, l, r };
      }
    }
  }
  const some = dark ? 4 : 18;
  if (!best || !live(rgb, w, best.l, some) || !live(rgb, w, best.r, some)) return null;
  return { ok: true, left: best.l, right: best.r, edges: true };
}
/**
 * Exactly where our own studio puts two people side by side (StageView: 16 px round the outside, 12 between, both 16:9 and in the
 * middle), on one plain colour. Nothing else is laid out like that, so they count as two people even when neither moves: a guest
 * with the camera off shows a photo, and with dark hair they were missed (Podcasting's test, 24 Dec 2026: 753 to 758, where the
 * clip then followed the middle of the screen and showed half of each face).
 */
function ourStage(rgb: Uint8Array, w: number, h: number, l: Tile, r: Tile): boolean {
  const k = w / 1920, near = (a: number, b: number, by = 0.006) => Math.abs(a - b) <= w * by, foot = h - l.y - l.h;
  // The gap has both boxes' rough edges in it, so it gets a little more room.
  const across = near(l.x, 16 * k) && near(w - r.x - r.w, 16 * k) && near(r.x - l.x - l.w, 12 * k, 0.01);
  return across && near(l.w, r.w) && near(l.y, r.y) && near(l.h, r.h) && near(l.y, foot) && near(l.h, (l.w * 9) / 16) && plainRound(rgb, w, h, l, r);
}
/** Least of a side that must show, and of all of them together. */
const SIDE = 0.6, LOOKS = 0.9;
/** What counts as a change for an outline that's nearly the background's own colour. */
const FAINT = 4;
/** One plain colour above, below, beside and between the two boxes, and out to the edges of the frame above and below them. */
function plainRound(rgb: Uint8Array, w: number, h: number, l: Tile, r: Tile): boolean {
  const spots: number[] = [], x1 = r.x + r.w, foot = l.y + l.h;
  for (let x = 1; x < w - 1; x += 3) { for (const y of [1, l.y >> 1, l.y - 4, foot + 5, (foot + h) >> 1, h - 2]) if (y > 0 && y < h && (y < l.y - 2 || y > foot + 3)) spots.push(y * w + x); }
  const mid = Math.round((l.x + l.w + r.x) / 2);
  for (let y = Math.max(1, l.y - 4); y < Math.min(h - 1, foot + 5); y += 2) for (const x of [l.x - 5, mid, x1 + 5]) if (x > 0 && x < w) spots.push(y * w + x);
  const back = [0, 1, 2].map((c) => spots.map((i) => rgb[i * 3 + c]).sort((a, b) => a - b)[spots.length >> 1]);
  // Nearly all: a logo in a corner is still a plain background.
  return spots.filter((i) => back.every((v, c) => Math.abs(rgb[i * 3 + c] - v) <= 8)).length >= spots.length * 0.93;
}
/**
 * Something in the tile, not one flat colour. least: how much contrast. On a plain background a little is enough: somebody with
 * dark skin in dark clothes and a dark room has little of it, and was turned away where somebody with light skin wasn't. What
 * was found by its outline has to move as well before it's taken for a person, and a card doesn't.
 */
function live(rgb: Uint8Array, w: number, t: Tile, least: number): boolean {
  const v: number[] = [];
  for (let y = t.y; y < t.y + t.h; y += 3) for (let x = t.x; x < t.x + t.w; x += 3) { const i = (y * w + x) * 3; v.push(0.299 * rgb[i] + 0.587 * rgb[i + 1] + 0.114 * rgb[i + 2]); }
  const m = mean(v);
  return Math.sqrt(mean(v.map((p) => (p - m) ** 2))) > least;
}

function onFlat(rgb: Uint8Array, w: number, h: number): TileAnalysis {
  const at = (x: number, y: number) => (y * w + x) * 3;
  // The background: the top band of the frame, which must be one flat colour.
  const top: number[][] = [[], [], []];
  for (let y = 0; y < Math.max(2, Math.round(h * 0.05)); y++) for (let x = 0; x < w; x += 2) for (let c = 0; c < 3; c++) top[c].push(rgb[at(x, y) + c]);
  let bg = top.map((v) => mean(v));
  let flat = top.every((v, c) => Math.sqrt(mean(v.map((p) => (p - bg[c]) ** 2))) < 10);
  if (!flat) {
    // The show's logo in a corner of that band (23 Dec 2026): still flat when nearly all of it is one colour.
    bg = top.map((v) => [...v].sort((x, y) => x - y)[v.length >> 1]);
    const n = top[0].length;
    let near = 0;
    for (let i = 0; i < n; i++) if (top.every((v, c) => Math.abs(v[i] - bg[c]) <= 8)) near++;
    flat = near / n >= 0.85;
  }
  if (!flat) return { ok: false, why: "no flat background" };
  const off = (x: number, y: number) => { const i = at(x, y); return Math.max(Math.abs(rgb[i] - bg[0]), Math.abs(rgb[i + 1] - bg[1]), Math.abs(rgb[i + 2] - bg[2])) > 24; };
  // Columns that are picture across the middle of the frame.
  const y0 = Math.round(h * 0.42), y1 = Math.round(h * 0.58);
  const isPic = Array.from({ length: w }, (_, x) => { let n = 0; for (let y = y0; y <= y1; y++) if (off(x, y)) n++; return n / (y1 - y0 + 1) >= 0.9; });
  const runs: [number, number][] = [];
  for (let x = 0; x < w; x++) {
    if (!isPic[x]) continue;
    const last = runs[runs.length - 1];
    if (last && x - last[1] <= 2) last[1] = x; else runs.push([x, x]);
  }
  const wide = runs.filter(([a, b]) => b - a + 1 >= w * 0.2);
  if (wide.length !== 2) return { ok: false, why: `${wide.length} tiles across the middle` };
  const [[la, lb], [ra, rb]] = wide;
  const lw = lb - la + 1, rw = rb - ra + 1;
  if (Math.min(lw, rw) / Math.max(lw, rw) < 0.82) return { ok: false, why: "tiles are unequal" };
  if (ra - lb > w * 0.12) return { ok: false, why: "tiles too far apart" };
  // Each tile's height: the rows (around the middle) where nearly all of its inner columns are picture.
  const rowsOf = (a: number, b: number): [number, number] | null => {
    const ia = a + Math.round((b - a) * 0.1), ib = b - Math.round((b - a) * 0.1);
    const full = (y: number) => { let n = 0, t = 0; for (let x = ia; x <= ib; x += 2) { t++; if (off(x, y)) n++; } return n / t >= 0.9; };
    const mid = Math.round(h / 2);
    if (!full(mid)) return null;
    let t = mid, bt = mid;
    while (t > 0 && full(t - 1)) t--;
    while (bt < h - 1 && full(bt + 1)) bt++;
    return bt - t + 1 >= h * 0.25 ? [t, bt] : null;
  };
  const lr = rowsOf(la, lb), rr = rowsOf(ra, rb);
  if (!lr || !rr) return { ok: false, why: "a tile has no height" };
  // Both people there: a live picture in each tile, not a flat card.
  const alive = (a: number, b: number, [t, bt]: [number, number]) => {
    const v: number[] = [];
    for (let y = t; y <= bt; y += 3) for (let x = a; x <= b; x += 3) { const i = at(x, y); v.push(0.299 * rgb[i] + 0.587 * rgb[i + 1] + 0.114 * rgb[i + 2]); }
    const m = mean(v);
    return Math.sqrt(mean(v.map((p) => (p - m) ** 2))) > 18;
  };
  if (!alive(la, lb, lr) || !alive(ra, rb, rr)) return { ok: false, why: "a tile is flat" };
  return { ok: true, left: { x: la, y: lr[0], w: lw, h: lr[1] - lr[0] + 1 }, right: { x: ra, y: rr[0], w: rw, h: rr[1] - rr[0] + 1 } };
}
