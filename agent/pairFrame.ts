// Two people in a clip, both whole (Andrew, 23 Dec 2026: a square clip cut off the top person's head). The two sat one above the
// other in the recording, which only side by side was looked for, so the crop followed one of them and started halfway down the
// other. Pure sums, so they can be tested without a video. The rule: a head that is in the recording is in the clip, clear of the band.
import { findTiles, type Tile } from "./layoutDetect.js";
import { wallSpot } from "./threeFrame.js";
export { findThree, sameThree, panelsFor, threeFor, setThree, wideClear, wideSpot, type Three } from "./threeFrame.js";

export type Box = { x: number; y: number; w: number; h: number };
/** edges: found by their outlines (a fade or a picture behind them), so nothing yet says they are people: see movesIn. */
export type Pair = { from: "side" | "stacked"; first: Tile; second: Tile; edges?: true };

/** Two framed tiles, beside each other or one above the other. first: the left or top one. */
export function findPair(rgb: Uint8Array, w: number, h: number): Pair | null {
  const side = findTiles(rgb, w, h);
  if (side.ok) return { from: "side", first: side.left, second: side.right, ...(side.edges && { edges: true as const }) };
  // Turned on its side, a stack is two tiles beside each other.
  const t = new Uint8Array(rgb.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) t[(x * h + y) * 3 + c] = rgb[(y * w + x) * 3 + c];
  const up = findTiles(t, h, w);
  if (!up.ok) return null;
  const back = (b: Tile): Tile => ({ x: b.y, y: b.x, w: b.h, h: b.w });
  return { from: "stacked", first: back(up.left), second: back(up.right), ...(up.edges && { edges: true as const }) };
}

/** The same two tiles in the same places (a scene that didn't change between two frames). */
export function samePair(a: Pair | null, b: Pair | null, w: number): boolean {
  if (!a || !b || a.from !== b.from) return false;
  return (["first", "second"] as const).every((k) => (["x", "y", "w", "h"] as const).every((d) => Math.abs(a[k][d] - b[k][d]) <= w * 0.03));
}

/** Whether something moves in this box between two frames: a person does, a slide, a web page or a photo doesn't. */
export function movesIn(a: Uint8Array, b: Uint8Array, w: number, t: Box): boolean {
  let n = 0, moved = 0;
  for (let y = t.y; y < t.y + t.h; y += 2) for (let x = t.x; x < t.x + t.w; x += 2) {
    const i = (y * w + x) * 3;
    n++;
    if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 36) moved++;
  }
  return n > 0 && moved / n > 0.004;
}

/**
 * The person's picture inside their tile: without the thin line round whoever is talking, and without the plain bars either side
 * of a phone held upright. Bars are looked for above the name card, and only taken off when both sides have about the same, and
 * the picture starts in a straight line down at least one of them. Somebody in front of a nearly black wall has dark sides too,
 * but there it's their hair that ends them: taken for bars, the cut was too narrow for their head (our own test, 23 Dec).
 */
export function pictureIn(rgb: Uint8Array, w: number, tile: Tile): Box {
  const edge = Math.max(1, Math.ceil(tile.w * 0.012));
  const t = { x: tile.x + edge, y: tile.y + edge, w: tile.w - 2 * edge, h: tile.h - 2 * edge };
  const y1 = t.y + Math.round(t.h * 0.7);
  const plain = (x: number) => {
    for (let c = 0; c < 3; c++) {
      let lo = 255, hi = 0;
      for (let y = t.y; y < y1; y++) { const v = rgb[(y * w + x) * 3 + c]; if (v < lo) lo = v; if (v > hi) hi = v; }
      if (hi - lo > 16 || hi > 70) return false;
    }
    return true;
  };
  let l = 0, r = 0;
  while (l < t.w / 2 && plain(t.x + l)) l++;
  while (r < t.w / 2 && plain(t.x + t.w - 1 - r)) r++;
  const bars = l >= t.w * 0.06 && r >= t.w * 0.06 && Math.abs(l - r) <= t.w * 0.06 && t.w - l - r >= t.w * 0.2;
  // How much of the column just past the bar (`into` the picture: 1 from the left, -1 from the right) isn't the bar's colour.
  const line = (bar: number, into: 1 | -1) => {
    const at = bar + into * Math.max(2, Math.ceil(tile.w * 0.012)), mid = bar - into * 2;
    let n = 0;
    for (let y = t.y; y < y1; y++) if ([0, 1, 2].some((c) => Math.abs(rgb[(y * w + at) * 3 + c] - rgb[(y * w + mid) * 3 + c]) > 16)) n++;
    return n / (y1 - t.y) >= 0.7;
  };
  // A video's compression smears the bar's edge over a few columns: enlarged, they'd be a thin dark line down the side.
  const smear = Math.max(1, Math.ceil(tile.w * 0.004));
  return bars && (line(t.x + l, 1) || line(t.x + t.w - 1 - r, -1)) ? { x: t.x + l + smear, y: t.y, w: t.w - l - r - 2 * smear, h: t.h } : t;
}

/** Which person's picture a spot is in: the one it's inside, else the nearest. */
export function whichOf(tiles: Box[], spot: Box): number {
  const cx = spot.x + spot.w / 2, cy = spot.y + spot.h / 2;
  const off = (b: Box) => Math.max(b.x - cx, 0, cx - b.x - b.w) + Math.max(b.y - cy, 0, cy - b.y - b.h);
  return tiles.reduce((best, t, k) => (off(t) < off(tiles[best]) ? k : best), 0);
}

/** A head, hair to chin. When we looked at more than one moment: everywhere it goes during the clip (reach), and each look (seen, t: seconds into the clip). */
export type Head = Box & { reach?: Box; seen?: { t: number; b: Box }[] };
/** One person's half: what is cut from the recording, where it goes, and, for somebody who moves more than the half can hold, where the cut is over time. */
export type Half = { crop: Box; to: Box; pan?: { t: number; x: number; y: number }[]; /** Room was left over this head for the captions (a square of three). */ wall?: true };
/** How much a picture may be enlarged to match the other person's head: past this, a phone's picture looks soft. */
export const MATCH_UP = 3.75;
const EYES = 0.45; // how far down a head the eyes are

/**
 * When to look at a clip's two people, in seconds from its start: close in at both ends, where people settle in and wrap up
 * (both real cut heads were there: 734 at 1.5-2 s, 735 in its last 2.5 s), and evenly in between. 5 to 9 looks.
 */
export function lookTimes(len: number): number[] {
  if (len <= 4) return [0.15, 0.5, 0.85].map((k) => len * k);
  const inner = Math.min(4, Math.max(1, Math.round((len - 5) / 9))), from = 1.8, to = len - 2.2;
  return [0.4, from, ...Array.from({ length: inner }, (_, k) => from + ((to - from) * (k + 1)) / (inner + 1)), to, len - 1, len - 0.3].map((t) => Math.min(len - 0.1, Math.max(0, t)));
}

/**
 * One head from several looks across a clip: where it usually is, and everywhere it goes (somebody leans in the last two
 * seconds: Podcasting, 23 Dec). A look that landed far from the rest is somebody or something else, and doesn't count.
 */
export function headOver(looks: (Box | null)[], times?: number[]): Head | null {
  const all = looks.filter((b): b is Box => !!b && b.w > 0 && b.h > 0);
  if (!all.length) return null;
  const mid = (v: number[]) => { const s = [...v].sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
  const usual = (b: Box[]) => { const w = mid(b.map((k) => k.w)), h = mid(b.map((k) => k.h)); return { x: mid(b.map((k) => k.x + k.w / 2)) - w / 2, y: mid(b.map((k) => k.y + k.h / 2)) - h / 2, w, h }; };
  const u = usual(all);
  const near = all.filter((b) => Math.abs(b.x + b.w / 2 - u.x - u.w / 2) <= u.w * 1.5 && Math.abs(b.y + b.h / 2 - u.y - u.h / 2) <= u.h && b.h <= u.h * 1.8 && b.h >= u.h * 0.5);
  if (!near.length) return u;
  const head = usual(near), x = Math.min(...near.map((b) => b.x)), y = Math.min(...near.map((b) => b.y));
  const seen = times && looks.map((b, i) => ({ t: times[i], b: b! })).filter((k) => near.includes(k.b)).sort((a, b) => a.t - b.t);
  return { ...head, reach: { x, y, w: Math.max(...near.map((b) => b.x + b.w)) - x, h: Math.max(...near.map((b) => b.y + b.h)) - y }, ...(seen ? { seen } : {}) };
}

/**
 * When to look again, to see when a move starts and ends: halfway between two looks that found the head in different places.
 * Only for somebody who goes further than a square's half can hold (a bit over half their picture's height); nobody else needs it.
 */
export function lookAgain(head: Head | null, pic: Box): number[] {
  if (!head?.reach || !head.seen || head.reach.w <= pic.h * 0.5) return [];
  const s = head.seen, moved = (a: Box, b: Box) => Math.abs(a.x + a.w / 2 - b.x - b.w / 2) > head.w * 0.12;
  return s.slice(1).flatMap((k, i) => (k.t - s[i].t > 0.5 && moved(k.b, s[i].b) ? [(k.t + s[i].t) / 2] : []));
}

/** The cut's place at each look, for a head that leaves it: still while the head is inside, moved over just enough when it isn't. */
export function panFor(crop: Box, head: Head | null, pic: Box): Half["pan"] {
  if (!head?.seen) return undefined;
  const out = (b: Box) => Math.max(crop.x - b.x, b.x + b.w - crop.x - crop.w, crop.y - b.y, b.y + b.h - crop.y - crop.h) > 0.5;
  if (!head.seen.some((k) => out(k.b))) return undefined;
  // A little room to spare on the side they move to, or the head's edge touches the cut's while both are on their way.
  const keep = (at: number, size: number, b: number, len: number, lo: number, hi: number) => {
    const m = Math.max(0, Math.min((size - len) / 2, size * 0.07));
    return Math.min(hi - size, Math.max(lo, Math.min(Math.max(at, b + len - size + m), b - m)));
  };
  const pan = head.seen.map(({ t, b }) => ({ t, x: keep(crop.x, crop.w, b.x, b.w, pic.x, pic.x + pic.w), y: keep(crop.y, crop.h, b.y, b.h, pic.y, pic.y + pic.h) }));
  return pan;
}

/** Where a head lands in the clip: its usual place, and each place we saw it, with the cut that follows it out and back. */
export function landsAt(head: Head, half: Half): { usual: Box; looks: Box[]; wall?: true } {
  const looks = head.seen?.map(({ b }, i) => lands(b, half.pan ? { crop: { ...half.crop, x: half.pan[i].x, y: half.pan[i].y }, to: half.to } : half));
  return { usual: lands(head, half), looks: looks ?? (head.reach ? [lands(head.reach, half)] : []), ...(half.wall ? { wall: true as const } : {}) };
}

/**
 * Each person in their own half of the clip, under a title band `band` tall: beside each other in a square, one over the other in
 * a vertical (PM, 23 Dec). The half is filled from their own picture at its full height, centred on their head (heads: hair to
 * chin). A picture narrower than its half (a phone held upright) keeps its width, and the height that has to go comes off below
 * their head. Then the two are matched: whoever's head is smaller comes closer, as far as their picture allows (MATCH_UP), and
 * their eyes go at one height. Null when a head would be cut, or we can't tell where one is and the cut could take it: the caller
 * then shows both tiles whole. Never past the picture's own edge, so nothing else can show.
 */
export function halvesFor(pics: [Box, Box], W: number, H: number, band: number, heads: [Head | null, Head | null] = [null, null], gap = 8): Half[] | null {
  const down = H > W;
  const w = down ? W : (W - gap) / 2, h = down ? (H - band - gap) / 2 : H - band;
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, v));
  const out = pics.map((whole, i) => {
    const head = heads[i];
    let all: Box | null = head?.reach ?? head;
    // The name card sits along the bottom. A vertical's crop starts partway into it, so that strip goes, unless it's needed for the head.
    const short = { ...whole, h: whole.h * 0.88 };
    const p = down && all && (short.h * w) / h < whole.w && all.y + all.h <= short.y + short.h && all.h <= short.h * 0.75 ? short : whole;
    const full = Math.min(p.w, (p.h * w) / h);
    // Somebody who moves up and down more than the half can hold: as much of it as fits, their usual place always in.
    const most = ((full * h) / w) * 0.92;
    if (head && all && all.h > most && head.h <= most) all = { ...all, y: clamp(all.y + (all.h - most) / 2, head.y + head.h - most, head.y), h: most };
    const at = (cw: number): Box | null => {
      const ch = (cw * h) / w;
      if (head ? all!.h > ch * 0.92 || head.w > cw : cw < p.w * 0.85 || ch < p.h * 0.85) return null;
      // On where their head mostly is, moved over just enough to keep all of where it goes.
      const mid = head ? head.x + head.w / 2 : p.x + p.w / 2;
      // More than fits: on their usual place, and the cut follows them out and back (pan). With no times to follow by: the middle of where it goes.
      const x = !all ? mid - cw / 2 : all.w <= cw ? clamp(mid - cw / 2, all.x + all.w - cw, all.x) : head!.seen ? mid - cw / 2 : clamp(all.x + all.w / 2 - cw / 2, head!.x + head!.w - cw, head!.x);
      // Air above the head, less of it when the head fills the half.
      const y = all ? all.y - Math.min(ch * 0.12, (ch - all.h) / 2) : p.y;
      return { x: clamp(x, p.x, p.x + p.w - cw), y: clamp(y, p.y, p.y + p.h - ch), w: cw, h: ch };
    };
    let crop = at(full);
    if (!crop) return null;
    // Somebody low in their picture: closer in, so their chin is above where the captions go.
    const chin = (c: Box) => (all!.y + all!.h - c.y) / c.h, low = down ? 0.82 : 0.69;
    if (head) for (let z = 0.96; chin(crop) > low && z >= 0.6; z -= 0.04) { const c = at(full * z); if (c && chin(c) < chin(crop)) crop = c; }
    return { p, head, all, at, crop, chin, low };
  });
  if (!out.every(Boolean)) return null;
  const two = out as NonNullable<(typeof out)[number]>[];
  if (two.every((s) => s.head)) {
    const size = (s: (typeof two)[number]) => s.head!.h / s.crop.h;
    const [near, far] = size(two[0]) >= size(two[1]) ? two : [two[1], two[0]];
    const c = far.at(Math.min(far.crop.w, Math.max((far.crop.w * size(far)) / size(near), w / MATCH_UP, far.all!.w / 0.9)));
    if (c) far.crop = c;
    // One eye line: each crop may slide while the head keeps some air above and its chin stays clear of the captions.
    const eye = (s: (typeof two)[number]) => (s.head!.y + s.head!.h * EYES - s.crop.y) / s.crop.h;
    const room = two.map((s) => {
      const end = Math.max(s.p.y, s.all!.y + s.all!.h - s.crop.h * Math.max(s.low, s.chin(s.crop)));
      const hi = clamp(s.all!.y - s.crop.h * 0.06, s.crop.y, s.p.y + s.p.h - s.crop.h), lo = Math.min(s.crop.y, end), e = s.head!.y + s.head!.h * EYES;
      return [(e - hi) / s.crop.h, (e - lo) / s.crop.h];
    });
    const lo = Math.max(room[0][0], room[1][0]), hi = Math.min(room[0][1], room[1][1]);
    const line = lo <= hi ? clamp((eye(two[0]) + eye(two[1])) / 2, lo, hi) : (lo + hi) / 2;
    two.forEach((s, i) => { s.crop = { ...s.crop, y: s.head!.y + s.head!.h * EYES - clamp(line, room[i][0], room[i][1]) * s.crop.h }; });
  }
  return two.map((s, i) => {
    const pan = panFor(s.crop, s.head, pics[i]);
    return { crop: s.crop, to: { x: down ? 0 : i * (w + gap), y: band + (down ? i * (h + gap) : 0), w, h }, ...(pan ? { pan } : {}) };
  });
}

/** Down a head, from hair to chin: the eyes, nose and mouth, which captions never cover. */
const FACE: [number, number] = [0.34, 0.86];

/**
 * Where the captions go, for a block `h` tall: its middle, and its size (1, or 0.9 when that's what it takes; never less, so a
 * podcaster's clips look alike). faces: where each head usually is, and every place we saw it (PM's order, 23 Dec 2026):
 *   1. never over anybody's eyes, nose or mouth where they usually are;
 *   2. in the lower half, or between two people one over the other (between: true). Elsewhere only when nothing else keeps 1, or
 *      when they're over a face in five looks or more. A short dip doesn't move them (PM accepted 734's);
 *      With three people: between the last two, so the captions are in the same place in every clip;
 *   3. off the whole head where it usually is;
 *      Between two people, the chin of the one on top counts for more than the hair of the one below;
 *   4. a lean may brush them with hair or a chin, as little as there's room for;
 *   5. as near `want` as the rest allows.
 *      In a square of three, on the wall over the last one's hair where there's room (wallSpot), and the rest of this only if not.
 * moved: a picture was moved past its own edge, so a head can be right at the join. Then, and only then, the captions may go under
 * the last person instead of over that head.
 */
export function captionSpot(faces: { usual: Box; looks: Box[]; wall?: true }[], H: number, band: number, h: number, want: number, between = false, moved = false): { centre: number; scale: number } {
  const air = Math.max(H * 0.0125, 24), mid = (b: Box) => b.y + b.h / 2, mids = faces.map((f) => mid(f.usual)).sort((a, b) => a - b);
  const zone = between && mids.length > 1 ? [mids[mids.length - 2], mids[mids.length - 1]] : [H * 0.72, H];
  let best = { centre: want, scale: 1 }, least = Infinity;
  // Three people: clear of the hair below as well. In a square always the smaller size, so there's room on both sides (Andrew,
  // 24 Dec 2026: 552 to 554, where the words touched it). In a vertical only when the full size leaves no air.
  const square = H <= 1080, last = faces.length > 2 && between ? faces.map((f) => f.usual).sort((x, y) => mid(y) - mid(x))[0] : null;
  if (!faces.length) return best;
  const own = faces.find((f) => f.wall)?.usual, wall = last && square ? wallSpot(own ?? last, want, h, !!own) : null;
  if (wall) return wall;
  for (const scale of last && square ? [0.9] : [1, 0.9]) {
    // What's drawn is a little less tall than its block.
    const half = (h * scale) / 2, ink = half * 0.85;
    const lo = band + H * 0.015 + half, hi = H * 0.98 - half;
    const over = (c: number, a: number, b: number) => Math.max(0, Math.min(c + ink, b) - Math.max(c - ink, a));
    for (let k = 0, n = Math.max(0, Math.ceil((hi - lo) / 2)); k <= n; k++) {
      const c = n ? lo + ((hi - lo) * k) / n : lo;
      let cost = Math.abs(c - want) * 0.05 + (scale < 1 ? (between && !last ? 1500 : 400) : 0) + (c < zone[0] || c > zone[1] ? (moved && c > zone[1] ? 900 : 1e5) : 0);
      for (const { usual, looks } of faces) {
        const face = (b: Box) => over(c, b.y + b.h * FACE[0], b.y + b.h * FACE[1]);
        if (face(usual) > 0) cost += 1e6 + face(usual) * 1e3;
        for (const b of looks) if (face(b) > 0) cost += 2e4 + face(b) * 20;
        const on = over(c, usual.y, usual.y + usual.h);
        cost += on > 0 ? 300 + on * 20 : 0;
        cost += Math.max(...looks.map((b) => over(c, b.y, b.y + b.h)), 0) * 2 + (over(c, usual.y - air, usual.y + usual.h + air) - on) * 1;
        // Between two people, whoever is on top: their chin moves with every word, so words right under it touch it (Andrew, 24 Dec
        // 2026: clip 746, and 759). Clear of it where there's room, and rather over the other one's hair than on it.
        if (between && mids.length > 1 && mid(usual) < mids[mids.length - 1]) {
          const chin = (b: Box) => over(c, b.y + b.h * FACE[1], b.y + b.h), foot = usual.y + usual.h;
          cost += chin(usual) * 60 + (looks.reduce((n, b) => n + chin(b), 0) / Math.max(1, looks.length)) * 60 + over(c, foot, foot + H * (last ? (square ? 0.04 : 0.012) : 0.03)) * 30;
        }
      }
      if (last) cost += square ? over(c, last.y - H * 0.035, last.y) * 40 : over(c, last.y - H * 0.01, last.y) * 40 + over(c, last.y, last.y + last.h) * 90;
      if (cost < least) { least = cost; best = { centre: c, scale }; }
    }
  }
  return best;
}

/** A frame a podcaster set: its middle and how much of the height shows, as fractions of the source (shared/clipFraming.ts). */
export type SetFrame = { x: number; y: number; h: number; past?: true; foot?: number; out?: true };
/** How much of what shows may lie past an edge of the person's picture, each way, when it's saved with past (PM, 24 Dec: about a fifth, or the soft part shows too much). */
export const PAST = 0.2;
export type FrameSet = SetFrame[][];

/**
 * Their frame as a cut, in the shape's own proportions and never past that person's picture, so nobody else shows in it.
 * past (Andrew, 24 Dec 2026: "adjust the image in all four directions, without it zooming"): it may reach past the edges, by PAST of
 * itself at most, and what's missing is filled (agent/fillFrame.ts). Zoom has the same limits either way. Without it: as before.
 * out (24 Dec 2026, a guest on an upright phone): zoomed out until all of the picture's height shows, though it's narrower than its
 * place; the sides are filled. The picture is all in it then, wherever it sits.
 */
export function setCrop(f: SetFrame, pic: Box, aspect: number, src: { w: number; h: number }): Box {
  const h = Math.min(Math.max(f.h * src.h, pic.h * 0.12), pic.h, f.out ? Infinity : pic.w / aspect), w = h * aspect;
  const inside = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, v));
  const px = Math.max(f.past ? w * PAST : 0, w - pic.w), py = f.past ? h * PAST : 0;
  return { x: inside(f.x * src.w - w / 2, pic.x - px, pic.x + pic.w - w + px), y: inside(f.y * src.h - h / 2, pic.y - py, pic.y + pic.h - h + py), w, h };
}

/** Two people as the podcaster placed them, in the same two halves as ours. */
export function setHalves(set: FrameSet, pics: [Box, Box], src: { w: number; h: number }, W: number, H: number, band: number, gap = 4): Half[] {
  const down = H > W, w = down ? W : (W - gap) / 2, h = down ? (H - band - gap) / 2 : H - band;
  return pics.map((p, i) => ({ crop: setCrop(set[i][0], p, w / h, src), to: { x: down ? 0 : i * (w + gap), y: band + (down ? i * (h + gap) : 0), w, h } }));
}

/** A cut of ours in the same terms, so the page can start from it. */
export const asFrame = (c: Box, src: { w: number; h: number }): SetFrame => ({ x: (c.x + c.w / 2) / src.w, y: (c.y + c.h / 2) / src.h, h: c.h / src.h });

/** A tile shown whole in the middle of its panel. */
export function wholeIn(tile: Box, panel: Box): { crop: Box; to: Box } {
  const s = Math.min(panel.w / tile.w, panel.h / tile.h), w = tile.w * s, h = tile.h * s;
  return { crop: tile, to: { x: panel.x + (panel.w - w) / 2, y: panel.y + (panel.h - h) / 2, w, h } };
}

/** Where a box in the recording (a face) lands in the clip. */
export function lands(face: Box, r: { crop: Box; to: Box }): Box {
  const sx = r.to.w / r.crop.w, sy = r.to.h / r.crop.h;
  return { x: r.to.x + (face.x - r.crop.x) * sx, y: r.to.y + (face.y - r.crop.y) * sy, w: face.w * sx, h: face.h * sy };
}
