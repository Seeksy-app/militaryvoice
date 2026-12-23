// Where faces are in a frame, and how open the eyes and mouth are (Andrew via PM, 23 Dec 2026: Claude judges, this measures). It only
// finds faces: nothing here can tell who somebody is, and no point of a face is kept or sent anywhere. Google's face models
// (agent/models, Apache 2.0), run on the CPU by ONNX Runtime. No runner on this machine, or it won't start: null, and Claude's
// own boxes are used as before.
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
export type Box = { x: number; y: number; w: number; h: number };
/** mesh: brow to chin, ear to ear; hair and hats aren't in it. blink: 0 open to 1 shut. lips: the gap between them, of the face's height. smile, frown: 0 to 1. yaw: degrees turned to a side. sure: above 0 is a face. */
export type Face = { mesh: Box; score: number; sure: number; blink: number; lips: number; smile: number; frown: number; yaw: number };
type Tensor = { data: Float32Array };
type Session = { run(feeds: Record<string, unknown>): Promise<Record<string, Tensor>> };
type Ort = { Tensor: new (type: "float32", data: Float32Array, dims: number[]) => unknown; InferenceSession: { create(file: string, o: Record<string, unknown>): Promise<Session> } };
export type Img = { data: Uint8Array; w: number; h: number };
const SUB = [0,1,4,5,6,7,8,10,13,14,17,21,33,37,39,40,46,52,53,54,55,58,61,63,65,66,67,70,78,80,81,82,84,87,88,91,93,95,103,105,107,109,127,132,133,136,144,145,146,148,149,150,152,153,154,155,157,158,159,160,161,162,163,168,172,173,176,178,181,185,191,195,197,234,246,249,251,263,267,269,270,276,282,283,284,285,288,291,293,295,296,297,300,308,310,311,312,314,317,318,321,323,324,332,334,336,338,356,361,362,365,373,374,375,377,378,379,380,381,382,384,385,386,387,388,389,390,397,398,400,402,405,409,415,454,466,468,469,470,471,472,473,474,475,476,477];
const iou = (a: Box, b: Box) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? (w * h) / (a.w * a.h + b.w * b.h - w * h) : 0; };
export type FaceFinder = { faces(img: Img, room?: Box): Promise<Face[]> };
async function open(): Promise<FaceFinder> {
  // Before it loads, which is why it isn't an import at the top: it reports its use to Microsoft unless told not to.
  process.env.ORT_DISABLE_TELEMETRY = "1";
  const from = process.env.ORT_MODULE || "onnxruntime-node", m = (await import(from)) as Ort & { default?: Ort }, ort = m.default ?? m;
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "models"), o = { intraOpNumThreads: 1, interOpNumThreads: 1, executionProviders: ["cpu"], logSeverityLevel: 3 };
  const [det, mesh, blend] = await Promise.all(["detect", "mesh", "blend"].map((n) => ort.InferenceSession.create(path.join(dir, `${n}.onnx`), o)));
  async function detect(img: Img): Promise<{ box: Box; score: number; eyes: number[] }[]> {
    const S = 192, k = S / Math.max(img.w, img.h), w = Math.round(img.w * k), h = Math.round(img.h * k), dx = (S - w) >> 1, dy = (S - h) >> 1;
    const small = await sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.length), { raw: { width: img.w, height: img.h, channels: 3 } }).resize(w, h, { fit: "fill", kernel: "linear" }).raw().toBuffer();
    const inp = new Float32Array(S * S * 3).fill(-1);
    for (let y = 0; y < h; y++) for (let x = 0, i = y * w * 3, j = ((y + dy) * S + dx) * 3; x < w * 3; x++) inp[j++] = small[i++] / 127.5 - 1;
    const r = await det.run({ input: new ort.Tensor("float32", inp, [1, S, S, 3]) }), reg = r.reshaped_regressor_face_4.data as Float32Array, cls = r.reshaped_classifier_face_4.data as Float32Array;
    const got: { box: Box; score: number; eyes: number[] }[] = [];
    for (let i = 0; i < 2304; i++) {
      const score = 1 / (1 + Math.exp(-Math.max(-100, Math.min(100, cls[i])))); if (score < 0.5) continue;
      const ax = ((i % 48) + 0.5) * 4, ay = (Math.floor(i / 48) + 0.5) * 4, b = i * 16, X = (v: number) => (v - dx) / k, Y = (v: number) => (v - dy) / k;
      got.push({ score, box: { x: X(ax + reg[b] - reg[b + 2] / 2), y: Y(ay + reg[b + 1] - reg[b + 3] / 2), w: reg[b + 2] / k, h: reg[b + 3] / k }, eyes: [X(ax + reg[b + 4]), Y(ay + reg[b + 5]), X(ax + reg[b + 6]), Y(ay + reg[b + 7])] });
    }
    // Overlapping answers for one face: their average, by score, as Google does.
    got.sort((a, b) => b.score - a.score); const out: typeof got = [];
    while (got.length) {
      const top = got[0], same = got.filter((g) => g === top || iou(g.box, top.box) > 0.3), sum = same.reduce((s, g) => s + g.score, 0), avg = (f: (g: (typeof got)[0]) => number) => same.reduce((s, g) => s + f(g) * g.score, 0) / sum;
      out.push({ score: top.score, box: { x: avg((g) => g.box.x), y: avg((g) => g.box.y), w: avg((g) => g.box.w), h: avg((g) => g.box.h) }, eyes: [0, 1, 2, 3].map((i) => avg((g) => g.eyes[i])) });
      for (const s of same) got.splice(got.indexOf(s), 1);
    }
    return out;
  }
  async function points(img: Img, d: { box: Box; score: number; eyes: number[] }): Promise<Face> {
    const S = 256, turn = Math.atan2(d.eyes[3] - d.eyes[1], d.eyes[2] - d.eyes[0]), side = Math.max(d.box.w, d.box.h) * 1.5, cx = d.box.x + d.box.w / 2, cy = d.box.y + d.box.h / 2, c = Math.cos(turn), s = Math.sin(turn), inp = new Float32Array(S * S * 3);
    // More than one pixel of the frame to one of theirs: average a few, or a big face comes out grainy.
    const n = Math.max(1, Math.min(4, Math.round(side / S)));
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const o3 = (y * S + x) * 3; let r = 0, g = 0, bl = 0;
      for (let q = 0; q < n * n; q++) {
        const u = ((x + ((q % n) + 0.5) / n) / S - 0.5) * side, v = ((y + (Math.floor(q / n) + 0.5) / n) / S - 0.5) * side, px = cx + u * c - v * s - 0.5, py = cy + u * s + v * c - 0.5;
        if (px < 0 || py < 0 || px >= img.w - 1 || py >= img.h - 1) continue;
        const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0, i = (y0 * img.w + x0) * 3, j = i + img.w * 3, D = img.data, A = (1 - fx) * (1 - fy), B = fx * (1 - fy), C = (1 - fx) * fy, E = fx * fy;
        r += D[i] * A + D[i + 3] * B + D[j] * C + D[j + 3] * E; g += D[i + 1] * A + D[i + 4] * B + D[j + 1] * C + D[j + 4] * E; bl += D[i + 2] * A + D[i + 5] * B + D[j + 2] * C + D[j + 5] * E;
      }
      const z = 255 * n * n; inp[o3] = r / z; inp[o3 + 1] = g / z; inp[o3 + 2] = bl / z;
    }
    const m = await mesh.run({ input_12: new ort.Tensor("float32", inp, [1, S, S, 3]) }), raw = m.Identity.data as Float32Array, sure = (m.Identity_1.data as Float32Array)[0], pts = new Float32Array(478 * 3);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < 478; i++) { const u = (raw[i * 3] / S - 0.5) * side, v = (raw[i * 3 + 1] / S - 0.5) * side, x = cx + u * c - v * s, y = cy + u * s + v * c; pts[i * 3] = x; pts[i * 3 + 1] = y; pts[i * 3 + 2] = (raw[i * 3 + 2] / S) * side; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const sub = new Float32Array(292); SUB.forEach((i, k) => { sub[k * 2] = pts[i * 3]; sub[k * 2 + 1] = pts[i * 3 + 1]; });
    const f = (await blend.run({ "serving_default_input_points:0": new ort.Tensor("float32", sub, [1, 146, 2]) }))["StatefulPartitionedCall:0"].data as Float32Array;
    const P = (i: number) => [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]], L = P(234), R = P(454), up = P(13), low = P(14), h = y1 - y0;
    return { mesh: { x: x0, y: y0, w: x1 - x0, h }, score: d.score, sure, blink: (f[9] + f[10]) / 2, smile: (f[44] + f[45]) / 2, frown: (f[1] + f[2] + f[30] + f[31]) / 4, lips: Math.hypot(up[0] - low[0], up[1] - low[1]) / Math.max(1, h), yaw: (Math.atan2(R[2] - L[2], Math.hypot(R[0] - L[0], R[1] - L[1])) * 180) / Math.PI };
  }
  /** room: one person's own picture. A face in a small tile is lost in the whole frame (192 pixels across is all it looks at). */
  return { async faces(img, room) {
    const r = room ?? { x: 0, y: 0, w: img.w, h: img.h }, X = Math.max(0, Math.round(r.x)), Y = Math.max(0, Math.round(r.y)), w = Math.min(img.w - X, Math.round(r.w)), h = Math.min(img.h - Y, Math.round(r.h));
    let part = img;
    if (w !== img.w || h !== img.h) { const d = new Uint8Array(w * h * 3); for (let y = 0; y < h; y++) d.set(img.data.subarray(((y + Y) * img.w + X) * 3, ((y + Y) * img.w + X + w) * 3), y * w * 3); part = { data: d, w, h }; }
    const out: Face[] = [];
    for (const d of await detect(part)) { const f = await points(img, { score: d.score, box: { ...d.box, x: d.box.x + X, y: d.box.y + Y }, eyes: d.eyes.map((v, i) => v + (i % 2 ? Y : X)) }); if (f.sure > 0) out.push(f); }
    return out;
  } };
}

let ready: Promise<FaceFinder | null> | null = null;
/** The one finder for this process, or null when it can't run here. */
export const faceFinder = (): Promise<FaceFinder | null> => (ready ??= open().catch((err: Error) => { console.warn(`[faces] not here, Claude looks alone: ${err.message.slice(0, 200)}`); return null; }));
/** The whole head round a face: room for hair or a cap above, and ears. A guess, for where to look; what's drawn is checked by eye. */
export const headOf = (m: Box): Box => ({ x: m.x - m.w * 0.14, y: m.y - m.h * 0.42, w: m.w * 1.28, h: m.h * 1.46 });
