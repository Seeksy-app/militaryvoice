// The guest's picture out of an episode's own video, for an episode with no photo of its guest (Andrew via PM, 24 Dec 2026). A lane of
// its own, like the clip thumbnails: nothing waits for it. Who the guest is comes from the names drawn on the video and never from a
// face (agent/guestNames.ts); then the best of their moments is cut out square. Not sure, or no good moment: nothing, and the
// episode keeps the show's cover. The server's half is server/guestStills.ts.
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { ASK_PICK, TOOL, askClaude, bestOf, frameHead, isBad, keepHead, priceOf, sheetOf, verdictsOf, whole, withAir, type Ask, type Run, type Shot, type Verdict } from "./clipThumbs.js";
import { clearOfTag, cutsTag } from "./nameTag.js";
import { findPair, findThree, pictureIn, type Box } from "./pairFrame.js";
import { guestIn, type Part, type Seen } from "./guestNames.js";

type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;
export type StillJob = { recordingId: number; claim: string; url: string; durationSec: number; /** The host's names, co-hosts too. */ hosts: string[]; /** Who the podcaster told us the guest is, or "". */ guest: string };
export type StillResult = { jpg: Buffer; at: number; name: string; costUsd: number; asks: number };

const LOOKS = 16, SIDE = 1000, MODEL = "claude-haiku-5-5";
/** A cut smaller than this many of the recording's pixels a side is a smudge at the size a page shows it. */
const SMALLEST = 180;

const box = (what: string) => ({ type: "object" as const, description: what, properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } }, required: ["x", "y", "w", "h"] });
const PEOPLE = {
  name: "people_on_screen",
  description: "The people in each numbered picture, and the name tag drawn on each of them.",
  input_schema: {
    type: "object" as const,
    properties: {
      pictures: {
        type: "array", description: "One for each picture, also one with nobody in it.",
        items: {
          type: "object",
          properties: {
            n: { type: "integer", description: "The picture's number." },
            people: {
              type: "array", description: "Everybody in it, however small or far back.",
              items: {
                type: "object",
                properties: {
                  name: { type: "string", description: "The name on the tag drawn on this person's own video tile, letter for letter: only the name, not the title or show on the line under it. Empty when there is no tag, or it can't be read. Never guess, and never say who somebody looks like." },
                  tag: box("The name tag, all of it, 0 to 1 of the whole picture. Leave out when there is none."),
                  tile: box("This person's own video tile, 0 to 1 of the whole picture. The whole picture when it isn't split into tiles."),
                  head: box("A tight box round the whole head, hair (or hat) to chin, 0 to 1 of the whole picture."),
                },
                required: ["name", "tile", "head"],
              },
            },
          },
          required: ["n", "people"],
        },
      },
    },
    required: ["pictures"],
  },
};
const ASK_PEOPLE = (n: number) => `These are ${n} numbered moments of one podcast video. A recording studio draws each person in a tile of their own, often with their name on a small tag in a corner of it. For each picture, list everybody in it and copy the name on their tag. Only copy names that are written there: a title on a banner, a sign, a shirt or a book is not a name tag, and a person with no tag has an empty name. Answer with the people_on_screen tool only.`;

/** The pictures one by one at a size where a small tag can be read: on one sheet it's a few dots. */
export type Look = (jpgs: Buffer[]) => Promise<{ input: unknown; costUsd: number }>;
export const lookAt: Look = async (jpgs) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("no key to ask with");
  const client = new Anthropic({ apiKey: key, timeout: 120_000, maxRetries: 1 });
  const content = [...jpgs.flatMap((j, i) => [{ type: "text", text: `Picture ${i + 1}:` }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: j.toString("base64") } }]), { type: "text", text: ASK_PEOPLE(jpgs.length) }];
  const res = await client.messages.create({ model: MODEL, max_tokens: 8000, output_config: { effort: "low" }, tools: [PEOPLE], tool_choice: { type: "auto" }, messages: [{ role: "user", content }] } as unknown as Anthropic.MessageCreateParamsNonStreaming);
  const p = priceOf(MODEL), use = res.content.find((c) => c.type === "tool_use");
  return { input: use?.type === "tool_use" && res.stop_reason !== "max_tokens" ? use.input : null, costUsd: (res.usage.input_tokens * p.in + res.usage.output_tokens * p.out) / 1e6 };
};

const partOf = (v: unknown): Part | null => {
  const b = v as Part | null, ok = !!b && [b.x, b.y, b.w, b.h].every((k) => typeof k === "number" && k >= -0.02 && k <= 1.02);
  if (!ok || b.w < 0.01 || b.h < 0.01) return null;
  const x = Math.max(0, b.x), y = Math.max(0, b.y);
  return { x, y, w: Math.min(1, b.x + b.w) - x, h: Math.min(1, b.y + b.h) - y };
};
/** What it answered, or null when it left a picture out or put somebody nowhere: then nothing in it is relied on. */
export function seenIn(v: unknown, count: number): Seen[][] | null {
  const all = (v as { pictures?: { n?: unknown; people?: unknown }[] } | null)?.pictures;
  if (!Array.isArray(all)) return null;
  const out: (Seen[] | undefined)[] = Array.from({ length: count });
  for (const p of all) {
    if (!Number.isInteger(p?.n) || !Array.isArray(p.people) || (p.n as number) < 1 || (p.n as number) > count) return null;
    const people = (p.people as Record<string, unknown>[]).map((x) => { const head = partOf(x?.head), tile = partOf(x?.tile), tag = partOf(x?.tag); return head && tile ? { name: typeof x.name === "string" ? x.name.trim().slice(0, 80) : "", head, tile, ...(tag ? { tag } : {}) } : null; });
    if (people.some((x) => !x)) return null;
    out[(p.n as number) - 1] = people as Seen[];
  }
  return out.every(Boolean) ? (out as Seen[][]) : null;
}

const has = (b: Box, x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
/** Their own picture, to the pixel where the layout is one we can measure; else the box it was given, a little in from the edge, so no strip of a neighbour shows. */
async function roomOf(file: string, p: Seen, alone: boolean, W: number, H: number): Promise<Box> {
  const cx = (p.head.x + p.head.w / 2) * W, cy = (p.head.y + p.head.h / 2) * H;
  const { data, info } = await sharp(file).resize(480).removeAlpha().raw().toBuffer({ resolveWithObject: true }), rgb = new Uint8Array(data), k = W / info.width;
  const pair = findPair(rgb, info.width, info.height), tiles = findThree(rgb, info.width, info.height)?.people ?? (pair ? [pair.first, pair.second] : []);
  for (const t of tiles) { const b = pictureIn(rgb, info.width, t), r = { x: b.x * k + 2, y: b.y * k + 2, w: b.w * k - 4, h: b.h * k - 4 }; if (has(r, cx, cy)) return r; }
  if (alone && p.tile.w > 0.9 && p.tile.h > 0.9) return { x: 0, y: 0, w: W, h: H };
  const t = { x: p.tile.x * W, y: p.tile.y * H, w: p.tile.w * W, h: p.tile.h * H }, inset = Math.max(4, Math.min(t.w, t.h) * 0.02);
  return { x: t.x + inset, y: t.y + inset, w: t.w - 2 * inset, h: t.h - 2 * inset };
}

/** The black a video is padded with: next to nothing in it. A dark wall or a black shirt has more. */
const BLACK = 24;
/** How many whole rows and columns of flat black there are at each edge of this part of the picture. A stray dot or two in a line still counts as black. */
async function blackEdges(file: string, b: Box, W: number, H: number): Promise<{ at: { left: number; top: number; width: number; height: number }; top: number; bottom: number; left: number; right: number }> {
  const at = whole(b, W, H), { data, info } = await sharp(file).extract(at).removeAlpha().raw().toBuffer({ resolveWithObject: true }), w = info.width, h = info.height, n = info.channels;
  const lit = (x: number, y: number) => { const i = (y * w + x) * n; return Math.max(data[i], data[i + 1], data[i + 2]) > BLACK; };
  const row = (y: number) => { let c = 0; for (let x = 0; x < w; x++) if (lit(x, y)) c++; return c <= w * 0.01; };
  let top = 0, bottom = 0, left = 0, right = 0;
  while (top < h && row(top)) top++;
  while (bottom < h - top && row(h - 1 - bottom)) bottom++;
  // Between those: a column is judged by the picture itself.
  const tall = h - top - bottom, col = (x: number) => { let c = 0; for (let y = top; y < h - bottom; y++) if (lit(x, y)) c++; return c <= tall * 0.01; };
  while (tall > 0 && left < w && col(left)) left++;
  while (tall > 0 && right < w - left && col(w - 1 - right)) right++;
  return { at, top, bottom, left, right };
}
/** The room without the black bars round it, and a little in from where they end: that line is soft. */
export async function offBars(file: string, room: Box, W: number, H: number): Promise<Box> {
  const { at, ...e } = await blackEdges(file, room, W, H), soft = (n: number) => (n ? n + 3 : 0);
  const [l, r, t, b] = [e.left, e.right, e.top, e.bottom].map(soft);
  return l || r || t || b ? { x: at.left + l, y: at.top + t, w: Math.max(0, at.width - l - r), h: Math.max(0, at.height - t - b) } : room;
}
/** A strip of black along an edge of the finished cut, thick enough to see. */
export async function hasBar(file: string, cut: Box, W: number, H: number): Promise<boolean> {
  const { at, top, bottom, left, right } = await blackEdges(file, cut, W, H);
  return Math.max(top, bottom) > at.height * 0.01 || Math.max(left, right) > at.width * 0.01;
}

/** The most of a picture that may be empty over their head: more than that is somebody low in the frame under a lot of ceiling. */
const AIR_ABOVE = 0.3;
const airAbove = (cut: Box, head: Box) => (head.y - cut.y) / cut.h;
/** Sat low in their own picture: closer in, on the same bottom edge, so it's their face and not the ceiling. null: that wouldn't hold their head. */
export function notLow(cut: Box, head: Box): Box | null {
  if (airAbove(cut, head) <= AIR_ABOVE) return cut;
  const bottom = cut.y + cut.h, side = (bottom - head.y) / (1 - AIR_ABOVE), k = cut.w / cut.h, w = side * k;
  if (side < head.h || w < head.w * 1.1) return null;
  const x = Math.min(Math.max(cut.x + (cut.w - w) / 2, head.x + head.w * 1.05 - w), head.x - head.w * 0.05);
  return { x: Math.min(Math.max(x, cut.x), cut.x + cut.w - w), y: bottom - side, w, h: side };
}

/** The second look, at the finished cuts and large: only their eyes. */
const EYES = {
  name: "eyes_check",
  description: "What each numbered picture shows of the person's eyes.",
  input_schema: {
    type: "object" as const,
    properties: {
      pictures: {
        type: "array", description: "One for each picture.",
        items: {
          type: "object",
          properties: {
            n: { type: "integer", description: "The picture's number." },
            pupils: { type: "string", enum: ["both", "one", "none"], description: "In how many eyes the pupil or the colored part can be seen. Glasses are fine when the eyes show through them. none: a blink, or lids that cover them." },
            gaze: { type: "string", enum: ["camera", "side", "down"], description: "camera: at or near the lens. side: to one side or up. down: at notes, a phone, a keyboard or the lower part of a screen, so the upper lids hang low over the eyes." },
          },
          required: ["n", "pupils", "gaze"],
        },
      },
    },
    required: ["pictures"],
  },
};
const ASK_EYES = (n: number) => `${n === 1 ? "This is a numbered picture" : `These are ${n} numbered pictures, left to right,`} of one person, meant for a podcast's page. For each one, look closely at both eyes and say what you see, not what would be nice. Narrow eyes, or eyes that are naturally heavy, are open when the pupils show. Eyelids seen from above with the eyes turned to something below are looking down. Answer with the eyes_check tool only.`;
/** The numbers of the pictures where both eyes are open and up. One it said nothing clear about isn't among them. */
export function eyesUp(v: unknown, count: number): Set<number> {
  const list = (v as { pictures?: { n?: unknown; pupils?: unknown; gaze?: unknown }[] } | null)?.pictures, ok = new Set<number>(), no = new Set<number>();
  for (const p of Array.isArray(list) ? list : []) if (Number.isInteger(p?.n) && (p.n as number) >= 1 && (p.n as number) <= count) (p.pupils === "both" && (p.gaze === "camera" || p.gaze === "side") ? ok : no).add(p.n as number);
  no.forEach((n) => ok.delete(n));
  return ok;
}
/** Never the guest's picture: eyes shut or turned down, or something over the face. Half shut waits for the second look: some people's eyes are narrow. */
const never = (v: Verdict) => isBad(v) || v.looking === "down";

/** Throws when there is nothing to use. final: looking again wouldn't change it. */
export async function makeStill(job: StillJob, run: Run, look: Look = lookAt, ask: Ask = askClaude, keep?: (name: string, jpg: Buffer) => void): Promise<StillResult> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `guest-${job.recordingId}-`));
  let costUsd = 0, asks = 0;
  const no = (why: string) => Object.assign(new Error(why), { final: true });
  try {
    // Not the first or last of it: an intro card, a greeting before the start, the credits.
    const times = Array.from({ length: LOOKS }, (_, i) => Math.round(job.durationSec * (0.06 + (0.88 * i) / (LOOKS - 1)) * 10) / 10), shots: Shot[] = [];
    if (!(job.durationSec >= 60)) throw no("too short to look at");
    let err: unknown = null;
    for (let i = 0; i < times.length; i += 4) await Promise.all(times.slice(i, i + 4).map(async (t, k) => {
      const file = path.join(dir, `g-${String(i + k).padStart(2, "0")}.jpg`);
      try { await run("ffmpeg", ["-nostdin", "-y", "-v", "error", "-ss", String(t), "-i", job.url, "-an", "-frames:v", "1", "-vf", "scale='min(1920,iw)':-2", "-q:v", "2", file]); await fs.access(file); shots.push({ file, t }); } catch (e) { err ??= e; }
    }));
    shots.sort((a, b) => a.t - b.t);
    // A few that wouldn't open is a hole in the file. Most of them is the network, or no video at all.
    if (shots.length < LOOKS / 2) throw new Error(`only ${shots.length} pictures came out of the recording${err ? `: ${(err as Error).message.slice(0, 120)}` : ""}`);
    const { width: W = 0, height: H = 0 } = await sharp(shots[0].file).metadata();

    const small = await Promise.all(shots.map((s) => sharp(s.file).resize({ width: 1568, withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer()));
    const said = await look(small); asks++; costUsd += said.costUsd;
    const moments = seenIn(said.input, shots.length);
    if (!moments) throw new Error("no clear answer about who is on screen");
    const { guest, why } = guestIn(moments, job.hosts, job.guest);
    if (!guest) throw no(why);

    // Their moments, close up: which one makes the picture.
    const theirs = await Promise.all(guest.at.map(async ({ moment, person }) => {
      const p = moments[moment][person], room = await offBars(shots[moment].file, await roomOf(shots[moment].file, p, moments[moment].length === 1, W, H), W, H), head: Box = { x: p.head.x * W, y: p.head.y * H, w: p.head.w * W, h: p.head.h * H };
      const w = Math.min(Math.max(head.w * 2.2, head.h * 1.9), room.w), h = Math.min(Math.max(head.w * 2.2, head.h * 1.9), room.h), at = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
      return { shot: moment, room, tag: p.tag, cut: { x: at(head.x + head.w / 2 - w / 2, room.x, room.x + room.w - w), y: at(head.y + head.h / 2 - h / 2, room.y, room.y + room.h - h), w, h } };
    }));
    const usable = theirs.filter((c) => c.cut.w >= 40 && c.cut.h >= 40);
    if (!usable.length) throw no("the guest is too small in the picture");
    const sheet = await sheetOf(shots, usable, W, H), a = await ask(sheet.jpg, ASK_PICK(usable.length), TOOL); asks++; costUsd += a.costUsd; keep?.("sheet", sheet.jpg);
    // Best first, each cut out as it would be shown. One with a black bar left in it, or too small, gives way to the next.
    const left = verdictsOf(a.input, usable.length).filter((v) => !never(v)).map((v, order) => ({ v, order })), cuts: { shot: number; cut: Box }[] = [];
    if (!left.length) throw no("no moment with their eyes open and up");
    let why2 = "";
    while (left.length) {
      const best = bestOf(left)!, c = usable[best.v.n - 1], head = sheet.back(best.v.n, best.v), start = frameHead(head, c.room, 1, { w: W, h: H });
      left.splice(left.indexOf(best), 1);
      let cut = keepHead(start, head, c.room, 1);
      if (!cut) { why2 ||= "their whole head isn't in the picture"; continue; }
      cut = notLow(cut, head);
      if (!cut) { why2 ||= "their head is too low in the picture"; continue; }
      // Their name tag all in it or not at all, as on a clip's thumbnail.
      const pad = 0.004, tag = c.tag && { x: (c.tag.x - pad) * W, y: (c.tag.y - pad) * H, w: (c.tag.w + 2 * pad) * W, h: (c.tag.h + 2 * pad) * H };
      if (tag && cutsTag(cut, tag)) cut = clearOfTag(cut, withAir(head, c.room, 0.6), tag, c.room) ?? cut;
      if (airAbove(cut, head) > AIR_ABOVE + 0.05) { why2 ||= "their head is too low in the picture"; continue; }
      if (Math.min(cut.w, cut.h) < SMALLEST) { why2 ||= "the guest is too small in the picture"; continue; }
      if (await hasBar(shots[c.shot].file, cut, W, H)) { why2 ||= "a black bar in the picture"; continue; }
      cuts.push({ shot: c.shot, cut });
    }
    if (!cuts.length) throw no(why2);
    const close = await sheetOf(shots, cuts, W, H, 512, cuts.length), e = await ask(close.jpg, ASK_EYES(cuts.length), EYES as unknown as typeof TOOL); asks++; costUsd += e.costUsd; keep?.("eyes", close.jpg);
    if (!e.input) throw new Error("no clear answer about their eyes");
    const up = eyesUp(e.input, cuts.length), c = cuts.find((_, i) => up.has(i + 1));
    if (!c) throw no("no moment with their eyes open and up");
    const cut = c.cut;
    const k = SIDE / cut.h, img = sharp(shots[c.shot].file).extract(whole(cut, W, H)).resize(SIDE, SIDE, { fit: "fill", kernel: "lanczos3" });
    return { jpg: await (k > 1.5 ? img.sharpen({ sigma: 0.8 }) : img).jpeg({ quality: 88 }).toBuffer(), at: shots[c.shot].t, name: guest.name, costUsd, asks };
  } catch (e) {
    throw Object.assign(e as Error, { costUsd, asks });
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** One at a time, a look every two minutes. The server says no unless its switch is on. */
export async function guestStillLane(api: Api, run: Run): Promise<void> {
  for (;;) {
    try {
      for (;;) {
        const { job } = await api<{ job: StillJob | null }>("POST", "/api/agent/guest-stills/claim", {});
        if (!job) break;
        const t0 = Date.now(), to = `/api/agent/guest-stills/${job.recordingId}`;
        try {
          const r = await makeStill(job, run);
          await api("POST", `${to}/done`, { claim: job.claim, at: r.at, name: r.name, ms: Date.now() - t0, costUsd: r.costUsd, asks: r.asks, jpg: r.jpg.toString("base64") });
          console.log(`[guest ${job.recordingId}] a picture in ${((Date.now() - t0) / 1000).toFixed(1)}s, $${r.costUsd.toFixed(4)}`);
        } catch (err) {
          const e = err as Error & { costUsd?: number; asks?: number; final?: boolean };
          console.warn(`[guest ${job.recordingId}] ${e.message.slice(0, 200)}`);
          await api("POST", `${to}/failed`, { claim: job.claim, error: e.message.slice(0, 200), ms: Date.now() - t0, costUsd: e.costUsd ?? 0, asks: e.asks ?? 0, final: e.final === true }).catch(() => {});
        }
      }
    } catch (err) {
      console.error("[guest] poll failed:", (err as Error).message);
    }
    await new Promise((r) => setTimeout(r, 120_000));
  }
}
