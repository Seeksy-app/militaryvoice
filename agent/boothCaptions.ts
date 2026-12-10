// Booth captions worker (Andrew, 10 Dec 2026: "Yes, build it"). Free: whisper.cpp base.en on the Alex VPS, no paid API.
//
// Runs on the Alex VPS as the docker container mv-booth-captions (agent/vps/update.sh), from the clipper's image, with
// a hard CPU limit and low CPU priority so it never slows the clipper. Every 10 s it asks
// /api/agent/booth-captions/room whether a live Radio booking is on air. While one is, it joins the station's room
// hidden (no tile, never on the station, can't publish audio or video) and listens only to the people carrying that
// booking's signupId: the next host often waits in the same room early, with a live mic.
//
// Each person's mic is cut into short pieces at their pauses (at most 8 s). Pieces with no voice in them are skipped,
// so whisper never invents words in silence. Each piece goes through whisper-cli (nice 19), and the line goes out on
// the room's "captions" topic as {type:"caption", speaker, text, final:true, role, signupId}, the shape the booth's
// useRoomCaption reads. Lines are whole, never word by word, about 6–12 s behind speech.
//
//   API_BASE=https://www.militaryvoices.io AGENT_TOKEN=… node --import tsx agent/boothCaptions.ts
// Try it on a recording (nothing joins, nothing is sent):
//   node --import tsx agent/boothCaptions.ts --file show.mp3 [--fast]
import { spawn } from "node:child_process";
import { writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const API_BASE = (process.env.API_BASE || "http://localhost:3000").replace(/\/+$/, "");
const AGENT_TOKEN = (process.env.AGENT_TOKEN || "").trim();
const WHISPER = process.env.WHISPER_BIN || "whisper-cli";
const MODEL = process.env.WHISPER_MODEL || "/models/ggml-base.en.bin";
const THREADS = String(Math.max(1, Number(process.env.WHISPER_THREADS) || 1));
const POLL_MS = 10_000;
const RATE = 16_000;
const TOPIC = "captions";

// How a piece is cut: it ends at a pause of PAUSE_MS once it is MIN_MS long, and never runs past MAX_MS.
const PAUSE_MS = 600;
const MIN_MS = 1_500;
const MAX_MS = 8_000;
/** Sound kept from just before the voice starts, so the first word isn't clipped. */
const PREROLL_MS = 300;
/** A piece with less voice than this in it is skipped (a cough, a click, a breath). */
const MIN_VOICE_MS = 400;
/** Below this loudness (int16 RMS) a frame is never voice, however quiet the room. */
const MIN_RMS = 300;
/** More pieces than this waiting for whisper: the oldest is dropped, so captions stay close to live. */
const MAX_QUEUE = 2;

const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

/** Cuts one voice into pieces at its pauses. Pure: frames in, pieces out. */
export class Chunker {
  private parts: Int16Array[] = [];
  private len = 0;
  private pre: Int16Array[] = [];
  private preLen = 0;
  private voiceMs = 0;
  private quietMs = 0;
  private floor = 150;
  private on = false;

  constructor(private emit: (pcm: Int16Array, voiceMs: number) => void) {}

  push(f: Int16Array) {
    if (!f.length) return;
    const ms = (f.length / RATE) * 1000;
    let sum = 0;
    for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
    const rms = Math.sqrt(sum / f.length);
    // The room's own noise: follows quiet frames, and creeps up only slowly through loud ones.
    if (rms < this.floor * 2) this.floor = this.floor * 0.98 + rms * 0.02;
    else this.floor *= 1.0005;
    const voice = rms > Math.max(MIN_RMS, this.floor * 2.5);
    if (!this.on) {
      this.pre.push(f);
      this.preLen += f.length;
      while (this.pre.length > 1 && ((this.preLen - this.pre[0].length) / RATE) * 1000 >= PREROLL_MS) this.preLen -= this.pre.shift()!.length;
      if (!voice) return;
      this.on = true;
      this.parts = this.pre;
      this.len = this.preLen;
      this.pre = [];
      this.preLen = 0;
      this.voiceMs = ms;
      this.quietMs = 0;
      return;
    }
    this.parts.push(f);
    this.len += f.length;
    if (voice) { this.voiceMs += ms; this.quietMs = 0; } else this.quietMs += ms;
    const lenMs = (this.len / RATE) * 1000;
    if ((this.quietMs >= PAUSE_MS && lenMs >= MIN_MS) || lenMs >= MAX_MS || this.quietMs >= 2 * PAUSE_MS) this.cut();
  }

  /** End the piece now (the person stopped, muted or left). */
  cut() {
    if (!this.on) return;
    const out = new Int16Array(this.len);
    let o = 0;
    for (const p of this.parts) { out.set(p, o); o += p.length; }
    const voiceMs = this.voiceMs;
    this.reset();
    if (voiceMs >= MIN_VOICE_MS) this.emit(out, voiceMs);
  }

  reset() {
    this.on = false;
    this.parts = [];
    this.len = 0;
    this.voiceMs = 0;
    this.quietMs = 0;
  }
}

function wav(pcm: Int16Array): Buffer {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** Lines whisper makes up from noise, kept only when the piece had real length to it. */
const MADE_UP = /^(thank you\.?|thanks for watching!?|thank you for watching\.?|you|bye\.?|okay\.?|\.+)$/i;

export function clean(raw: string, voiceMs: number): string {
  const text = raw
    .replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|[♪♫]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!/[a-z0-9]/i.test(text)) return "";
  if (MADE_UP.test(text) && voiceMs < 1_500) return "";
  return text;
}

let seq = 0;
/** One piece through whisper-cli at the lowest CPU priority. Returns the text, or "" for nothing heard. */
export async function transcribe(pcm: Int16Array, prompt: string): Promise<string> {
  const file = join(tmpdir(), `booth-cap-${process.pid}-${seq++}.wav`);
  await writeFile(file, wav(pcm));
  try {
    const args = ["-n", "19", WHISPER, "-m", MODEL, "-f", file, "-l", "en", "-nt", "-np", "-t", THREADS];
    if (prompt) args.push("--prompt", prompt);
    return await new Promise<string>((ok, bad) => {
      const p = spawn("nice", args, { stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      let err = "";
      p.stdout.on("data", (d) => { out += d; });
      p.stderr.on("data", (d) => { err += d; });
      const kill = setTimeout(() => p.kill("SIGKILL"), 20_000);
      p.on("error", (e) => { clearTimeout(kill); bad(e); });
      p.on("close", (code) => { clearTimeout(kill); code === 0 ? ok(out.trim()) : bad(new Error(`whisper exit ${code}: ${err.trim().split("\n").pop() ?? ""}`)); });
    });
  } finally {
    await rm(file, { force: true });
  }
}

/** Whisper's hint: the show, the host and the military words, kept short so it can't take over the line. */
export function promptOf(raw: string): string {
  return raw.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 40).join(", ");
}

type Piece = { pcm: Int16Array; voiceMs: number; cutAt: number; send: (text: string) => void; prompt: string };
/** One whisper at a time for the whole worker: the box's CPU goes to the clipper first. */
class Queue {
  constructor(private max = MAX_QUEUE) {}
  private q: Piece[] = [];
  private busy = false;
  stats = { pieces: 0, lines: 0, empty: 0, dropped: 0, failed: 0, whisperMs: 0, audioMs: 0, maxLagMs: 0 };

  add(p: Piece) {
    this.q.push(p);
    while (this.q.length > this.max) { this.q.shift(); this.stats.dropped++; }
    void this.run();
  }

  private async run() {
    if (this.busy) return;
    this.busy = true;
    try {
      for (let p = this.q.shift(); p; p = this.q.shift()) {
        const t0 = Date.now();
        try {
          const text = clean(await transcribe(p.pcm, p.prompt), p.voiceMs);
          this.stats.pieces++;
          this.stats.whisperMs += Date.now() - t0;
          this.stats.audioMs += (p.pcm.length / RATE) * 1000;
          if (!text) { this.stats.empty++; continue; }
          this.stats.lines++;
          this.stats.maxLagMs = Math.max(this.stats.maxLagMs, Date.now() - p.cutAt);
          p.send(text);
        } catch (err) {
          this.stats.failed++;
          log(`whisper failed: ${(err as Error).message}`);
        }
      }
    } finally {
      this.busy = false;
    }
  }
}

// ---- Trying it on a recording ----------------------------------------------------------------------------------------
async function fromFile(path: string, fast: boolean) {
  // The live prompt comes from the API (show, host and shared/captions.ts MILITARY_KEYTERMS); the image has no shared/.
  const prompt = promptOf(process.env.WHISPER_PROMPT || "MilitaryVoices Radio, veterans, VA, DD-214, GI Bill, PCS, TDY, deployment, PTSD, Semper Fi, Hooah");
  // Fast: the whole file at once, so nothing is dropped; the timing shows whisper's own speed.
  const queue = new Queue(fast ? Infinity : MAX_QUEUE);
  const start = Date.now();
  let audioAt = 0;
  const chunker = new Chunker((pcm, voiceMs) => {
    const at = audioAt;
    queue.add({ pcm, voiceMs, cutAt: Date.now(), prompt, send: (text) => console.log(`[${(at / 1000).toFixed(1)}s audio, +${((Date.now() - start) / 1000 - (fast ? 0 : at / 1000)).toFixed(1)}s] ${text}`) });
  });
  const ff = spawn("ffmpeg", ["-v", "error", "-i", path, "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"], { stdio: ["ignore", "pipe", "inherit"] });
  const FRAME = RATE / 100; // 10 ms, the size LiveKit hands over
  let rest = Buffer.alloc(0);
  for await (const d of ff.stdout as AsyncIterable<Buffer>) {
    rest = Buffer.concat([rest, d]);
    while (rest.length >= FRAME * 2) {
      const f = new Int16Array(FRAME);
      for (let i = 0; i < FRAME; i++) f[i] = rest.readInt16LE(i * 2);
      rest = rest.subarray(FRAME * 2);
      chunker.push(f);
      audioAt += 10;
      if (!fast && audioAt % 1000 === 0) {
        const ahead = audioAt - (Date.now() - start);
        if (ahead > 0) await new Promise((r) => setTimeout(r, ahead));
      }
    }
  }
  chunker.cut();
  while ((queue as unknown as { busy: boolean }).busy || (queue as unknown as { q: Piece[] }).q.length) await new Promise((r) => setTimeout(r, 200));
  const s = queue.stats;
  console.log(JSON.stringify({ audioSec: Math.round(audioAt / 1000), ...s, whisperPerAudioSec: s.audioMs ? +(s.whisperMs / s.audioMs).toFixed(3) : 0, avgWhisperMs: s.pieces ? Math.round(s.whisperMs / s.pieces) : 0 }));
}

// ---- Live ------------------------------------------------------------------------------------------------------------
type Pass = { on: false } | { on: true; room: string; url: string; token: string; signupId: number; show: string; host: string; prompt: string; offAirAtUtc: string };

async function api<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { headers: { "x-agent-token": AGENT_TOKEN }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`GET ${path} → ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function live() {
  if (!AGENT_TOKEN) { console.error("No AGENT_TOKEN."); process.exit(1); }
  const { Room, RoomEvent, AudioStream, TrackKind, TrackSource, dispose } = await import("@livekit/rtc-node");
  type RemoteTrack = import("@livekit/rtc-node").RemoteTrack;
  type RemoteParticipant = import("@livekit/rtc-node").RemoteParticipant;
  type RemoteTrackPublication = import("@livekit/rtc-node").RemoteTrackPublication;
  const enc = new TextEncoder();
  const queue = new Queue();

  class Session {
    readonly room = new Room();
    signupId = 0;
    prompt = "";
    closed = false;
    private voices = new Map<string, { sid: string; stop: () => void }>();
    constructor(readonly name: string) {}

    async start(pass: Extract<Pass, { on: true }>) {
      this.update(pass);
      this.room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
        if (track.kind !== TrackKind.KIND_AUDIO || !p.attributes?.signupId) return;
        // Their mic only, never a shared screen's sound.
        const source = pub.source ?? TrackSource.SOURCE_UNKNOWN;
        if (source !== TrackSource.SOURCE_MICROPHONE && source !== TrackSource.SOURCE_UNKNOWN) return;
        this.voices.get(p.identity)?.stop();
        this.voices.set(p.identity, this.listen(track, pub, p));
      });
      this.room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack, _pub: RemoteTrackPublication, p: RemoteParticipant) => {
        const v = this.voices.get(p.identity);
        if (v && v.sid === track.sid) { v.stop(); this.voices.delete(p.identity); }
      });
      this.room.on(RoomEvent.Disconnected, () => { log(`${this.name}: disconnected`); void this.stop(); });
      await this.room.connect(pass.url, pass.token, { autoSubscribe: true, dynacast: false });
      log(`${this.name}: joined (hidden) for booking ${pass.signupId}`);
    }

    update(pass: Extract<Pass, { on: true }>) {
      if (this.signupId && this.signupId !== pass.signupId) log(`${this.name}: now booking ${pass.signupId}`);
      this.signupId = pass.signupId;
      this.prompt = promptOf(pass.prompt);
    }

    private listen(track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) {
      let stopped = false;
      const chunker = new Chunker((pcm, voiceMs) => {
        const signupId = this.signupId;
        const prompt = this.prompt;
        queue.add({
          pcm, voiceMs, cutAt: Date.now(), prompt,
          send: (text) => {
            // Still on air for the same booking: a line that finishes after the slot moved on is dropped.
            if (this.closed || this.signupId !== signupId) return;
            const msg = { type: "caption", speaker: (p.name || "").trim(), text, final: true, role: p.attributes?.role === "guest" ? "guest" : "host", signupId };
            void this.room.localParticipant?.publishData(enc.encode(JSON.stringify(msg)), { reliable: true, topic: TOPIC }).catch(() => {});
          },
        });
      });
      void (async () => {
        const reader = new AudioStream(track, { sampleRate: RATE, numChannels: 1 }).getReader();
        try {
          for (;;) {
            const { done, value: f } = await reader.read();
            if (done || stopped || this.closed) break;
            const wanted = !pub.muted && p.attributes?.signupId === String(this.signupId);
            if (!wanted) { chunker.reset(); continue; }
            chunker.push(f.data);
          }
        } catch { /* the track went away */ }
        reader.releaseLock();
        chunker.cut();
      })();
      log(`${this.name}: listening to ${p.identity} (booking ${p.attributes?.signupId})`);
      return { sid: track.sid ?? "", stop: () => { stopped = true; } };
    }

    async stop() {
      if (this.closed) return;
      this.closed = true;
      for (const v of this.voices.values()) v.stop();
      this.voices.clear();
      await this.room.disconnect().catch(() => {});
      log(`${this.name}: left`);
    }
  }

  let session: Session | null = null;
  const poll = async () => {
    let pass: Pass;
    try { pass = await api<Pass>("/api/agent/booth-captions/room"); }
    catch (err) { log(`poll failed: ${(err as Error).message}`); return; } // a failed poll is never "off air"
    if (session?.closed) session = null;
    if (!pass.on) { if (session) { await session.stop(); session = null; } return; }
    if (session && session.name === pass.room) { session.update(pass); return; }
    if (session) await session.stop();
    session = new Session(pass.room);
    try { await session.start(pass); }
    catch (err) { log(`${pass.room}: couldn't join: ${(err as Error).message}`); await session.stop(); session = null; }
  };

  log(`Booth captions watching ${API_BASE} every ${POLL_MS / 1000}s (whisper ${MODEL}, ${THREADS} thread)`);
  // Whisper once on a second of quiet, so Admin → System health shows whether the box's build works before any show.
  const t0 = Date.now();
  const check = await transcribe(new Int16Array(RATE), "").then(() => `whisper ok in ${Date.now() - t0} ms`, (e) => `whisper FAILED: ${(e as Error).message.slice(0, 120)}`);
  log(check);
  await fetch(`${API_BASE}/api/agent/worker-note`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-agent-token": AGENT_TOKEN },
    body: JSON.stringify({ text: `${process.env.WORKER_NAME || "local"}: booth captions worker started, ${check}` }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => {});
  let stopping = false;
  const quit = async () => {
    if (stopping) return;
    stopping = true;
    log("stopping");
    await session?.stop();
    await dispose().catch(() => {});
    process.exit(0);
  };
  process.on("SIGTERM", () => void quit());
  process.on("SIGINT", () => void quit());
  setInterval(() => {
    const s = queue.stats;
    if (s.pieces) log(`last 10 min: ${s.lines} lines, ${s.empty} empty, ${s.dropped} dropped, ${s.failed} failed, whisper ${(s.whisperMs / Math.max(1, s.audioMs)).toFixed(2)}× audio, slowest line ${(s.maxLagMs / 1000).toFixed(1)} s after the pause`);
    queue.stats = { pieces: 0, lines: 0, empty: 0, dropped: 0, failed: 0, whisperMs: 0, audioMs: 0, maxLagMs: 0 };
  }, 600_000);
  for (;;) {
    await poll();
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

const fileAt = process.argv.indexOf("--file");
if (fileAt > 0) void fromFile(process.argv[fileAt + 1], process.argv.includes("--fast"));
else void live();
