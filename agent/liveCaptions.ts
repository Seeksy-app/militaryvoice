// Live closed captions worker (Andrew, 30 Nov 2026: "Yes, build it"; Deepgram nova-3, capped at 600 minutes a day).
//
// Runs on the Alex VPS as the docker container mv-captions (agent/vps/update.sh), from the clipper's image. Every 15s
// (and within ~2 s of a recording or live stream starting or stopping, via /api/agent/captions/rev) it asks /api/agent/captions/rooms which My Studio rooms want captions. A room is listed only while it is recording or
// live and the host has captions on (watch page or stream) and today's minutes are under the cap; never for people just
// sitting in the room or the green room. It joins each one hidden (no tile, never filmed, can't publish audio or video)
// and streams each on-stage, unmuted mic to Deepgram on its own connection, so every line carries that person's name.
//
// Lines go out on the room's "captions" topic: {type:"caption", speaker, text, final, role}. Interim words from one
// speaker replace each other until the final line. Finished lines go back to the API, which keeps them only while a
// recording runs (for the .srt/.vtt). It never touches scenes, the live switch or anything else in the room.
//
// It holds only the agent token (and the box's own Deepgram key, if set). Seconds sent to Deepgram are reported every
// minute; the API answers whether today's cap is hit, and if it is the worker leaves every room.
//
//   API_BASE=https://www.militaryvoices.ai AGENT_TOKEN=… node --import tsx agent/liveCaptions.ts
import {
  Room, RoomEvent, AudioStream, TrackKind, TrackSource, dispose,
  type RemoteTrack, type RemoteParticipant, type RemoteTrackPublication, type Participant, type TrackPublication,
} from "@livekit/rtc-node";
import WebSocket from "ws";

const API_BASE = (process.env.API_BASE || "http://localhost:3000").replace(/\/+$/, "");
const AGENT_TOKEN = (process.env.AGENT_TOKEN || "").trim();
const POLL_MS = 15_000;
/** The API's "who's on air changed" mark, read this often, so captions start (and stop billing) within ~2 s. */
const REV_MS = 2_000;
/** Polls in a row a room can be missing before we leave it (one LiveKit list hiccup isn't "off air"). */
const MISSES_TO_LEAVE = 2;
const RATE = 16_000;
/** Audio goes to Deepgram in 100ms pieces. */
const CHUNK = RATE / 10;
const TOPIC = "captions";

const enc = new TextEncoder();
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { "content-type": "application/json", "x-agent-token": AGENT_TOKEN },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

type RoomPass = { studioId: number; room: string; url: string; token: string; keyterms: string[]; recording: boolean };
type Done = { at: number; end: number; speaker: string; role: "host" | "guest"; text: string };

const real = (id: string) => /^(owner|guest)-/.test(id);
/** On stage: the host always; a guest unless they're held backstage (the green room). */
const onStage = (p: Participant) => p.identity.startsWith("owner-") || (p.attributes?.stage ?? "on") !== "off";
const roleOf = (p: Participant): "host" | "guest" => (p.identity.startsWith("owner-") ? "host" : "guest");

/** One person's mic: its own Deepgram connection, open only while it's unmuted and on stage. */
class Voice {
  private ws: WebSocket | null = null;
  private busy = false;
  private pending: Int16Array[] = [];
  private pendingLen = 0;
  /** Wall-clock ms of the first sample this connection sent: Deepgram's times are from there. */
  private t0 = 0;
  sentMs = 0;
  closed = false;

  constructor(private s: Session, readonly key: string, private p: RemoteParticipant, private pub: RemoteTrackPublication, readonly track: RemoteTrack) {
    void this.read(track);
  }

  private wanted() { return !this.closed && this.s.allowed && !this.pub.muted && onStage(this.p); }

  private async read(track: RemoteTrack) {
    const reader = new AudioStream(track, { sampleRate: RATE, numChannels: 1 }).getReader();
    try {
      for (;;) {
        const { done, value: f } = await reader.read();
        if (done || this.closed) break;
        if (!this.wanted()) { if (this.ws) this.shut(); continue; }
        if (!this.ws) { if (!this.busy) void this.open(); continue; }
        if (this.ws.readyState !== WebSocket.OPEN) continue;
        this.pending.push(f.data);
        this.pendingLen += f.data.length;
        if (this.pendingLen < CHUNK) continue;
        const out = new Int16Array(this.pendingLen);
        let o = 0;
        for (const x of this.pending) { out.set(x, o); o += x.length; }
        this.pending = [];
        this.pendingLen = 0;
        if (!this.t0) this.t0 = Date.now() - (out.length / RATE) * 1000;
        this.ws.send(Buffer.from(out.buffer));
        this.sentMs += (out.length / RATE) * 1000;
      }
    } catch { /* the track went away */ }
    reader.releaseLock();
    this.stop();
  }

  private async open() {
    this.busy = true;
    try {
      const own = (process.env.DEEPGRAM_API_KEY || "").trim();
      const auth = own ? `Token ${own}` : `Bearer ${(await api<{ token: string }>("POST", "/api/agent/captions/stt-token")).token}`;
      if (!this.wanted()) return;
      // mip_opt_out: Deepgram keeps request audio to train its models unless each request opts out (19 Dec, PM).
      const q = new URLSearchParams({ model: "nova-3", language: "en-US", encoding: "linear16", sample_rate: String(RATE), channels: "1", interim_results: "true", smart_format: "true", punctuate: "true", endpointing: "300", mip_opt_out: "true" });
      for (const k of this.s.keyterms) q.append("keyterm", k);
      const ws = new WebSocket(`wss://api.deepgram.com/v1/listen?${q}`, { headers: { Authorization: auth } });
      ws.on("message", (raw) => this.heard(raw));
      ws.on("close", () => { if (this.ws === ws) { this.ws = null; this.t0 = 0; } });
      ws.on("error", (e) => log(`studio ${this.s.id}: deepgram (${this.key}): ${(e as Error).message}`));
      await new Promise<void>((ok, bad) => { ws.once("open", () => ok()); ws.once("error", bad); });
      this.ws = ws;
      this.t0 = 0;
      log(`studio ${this.s.id}: captions on for ${this.p.name || this.p.identity}`);
    } catch (err) {
      log(`studio ${this.s.id}: couldn't start captions for ${this.key}: ${(err as Error).message}`);
      await new Promise((r) => setTimeout(r, 10_000));
    } finally {
      this.busy = false;
    }
  }

  private heard(raw: WebSocket.RawData) {
    let m: { type?: string; is_final?: boolean; start?: number; duration?: number; channel?: { alternatives?: { transcript?: string }[] } } = {};
    try { m = JSON.parse(String(raw)); } catch { return; }
    if (m.type !== "Results") return;
    const text = (m.channel?.alternatives?.[0]?.transcript ?? "").trim();
    if (!text) return;
    const speaker = (this.p.name || "").trim();
    const role = roleOf(this.p);
    const final = m.is_final === true;
    this.s.send({ type: "caption", speaker, text, final, role }, final);
    if (final && this.t0) {
      const at = this.t0 + (m.start ?? 0) * 1000;
      this.s.done.push({ at: Math.round(at), end: Math.round(at + (m.duration ?? 0) * 1000), speaker, role, text });
    }
  }

  /** Close the connection (muted, off stage, capped); the mic keeps being read so it can reopen. */
  shut() {
    const ws = this.ws;
    this.ws = null;
    this.t0 = 0;
    this.pending = [];
    this.pendingLen = 0;
    if (!ws) return;
    try { ws.send(JSON.stringify({ type: "CloseStream" })); } catch { /* closing anyway */ }
    setTimeout(() => { try { ws.close(); } catch { /* gone */ } }, 1500);
  }

  stop() {
    if (this.closed) return;
    this.closed = true;
    this.shut();
    // Still counted after it's gone.
    this.s.gone += this.sentMs;
    if (this.s.voices.get(this.key) === this) this.s.voices.delete(this.key);
  }
}

class Session {
  readonly id: number;
  private room = new Room();
  readonly voices = new Map<string, Voice>();
  keyterms: string[];
  /** False when today's cap is hit: every connection closes. */
  allowed = true;
  done: Done[] = [];
  missed = 0;
  private closed = false;
  private sentReported = 0;

  constructor(pass: RoomPass) {
    this.id = pass.studioId;
    this.keyterms = pass.keyterms;
  }

  async start(pass: RoomPass) {
    const room = this.room;
    room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
      // People's voices only: never the player bot's music or clips.
      if (track.kind !== TrackKind.KIND_AUDIO || !real(p.identity)) return;
      // Their mic only (never a shared screen's sound), and one per person: a second mic track (another tab or
      // device, or the browser swapping mics) replaces the first rather than running beside it, which double-billed
      // Andrew's first recording (30 Nov). The newest is the one they just switched to.
      const source = pub.source ?? TrackSource.SOURCE_UNKNOWN;
      if (source !== TrackSource.SOURCE_MICROPHONE && source !== TrackSource.SOURCE_UNKNOWN) {
        log(`studio ${this.id}: skipping ${p.identity}'s ${TrackSource[source] ?? source} track ${track.sid}`);
        return;
      }
      const old = this.voices.get(p.identity);
      log(`studio ${this.id}: mic track ${track.sid} for ${p.name || p.identity} (${TrackSource[source] ?? source}, ${pub.mimeType || "?"}${pub.muted ? ", muted" : ""})${old ? `, replacing ${old.track.sid}` : ""}`);
      old?.stop();
      this.voices.set(p.identity, new Voice(this, p.identity, p, pub, track));
    });
    room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack, _pub: RemoteTrackPublication, p: RemoteParticipant) => {
      const v = this.voices.get(p.identity);
      if (v && v.track.sid === track.sid) v.stop();
    });
    // Muted or sent to the green room: that connection closes at once (the next frame would do it too).
    room.on(RoomEvent.TrackMuted, (pub: TrackPublication, p: Participant) => { if (real(p.identity) && pub.kind === TrackKind.KIND_AUDIO) this.voices.get(p.identity)?.shut(); });
    room.on(RoomEvent.ParticipantAttributesChanged, (_c: Record<string, string>, p: Participant) => { if (real(p.identity) && !onStage(p)) this.voices.get(p.identity)?.shut(); });
    room.on(RoomEvent.Disconnected, () => { log(`studio ${this.id}: disconnected`); void this.stop(); });
    await room.connect(pass.url, pass.token, { autoSubscribe: true, dynacast: false });
    log(`studio ${this.id}: captions joined (hidden)${pass.recording ? ", recording" : ""}`);
  }

  update(pass: RoomPass) {
    this.keyterms = pass.keyterms;
  }

  cap() {
    this.allowed = false;
    for (const v of this.voices.values()) v.shut();
  }

  /** To everyone in the room (the watch page, the filmed page). Interim words may drop; finished lines may not. */
  send(msg: object, final: boolean) {
    void this.room.localParticipant?.publishData(enc.encode(JSON.stringify(msg)), { reliable: final, topic: TOPIC }).catch(() => {});
  }

  /** Finished lines to the API (kept only while recording). */
  async flush() {
    if (!this.done.length) return;
    const lines = this.done.splice(0, 200);
    try { await api("POST", "/api/agent/captions/lines", { studioId: this.id, lines }); }
    catch (err) { log(`studio ${this.id}: lines not sent: ${(err as Error).message}`); if (this.done.length < 1000) this.done.unshift(...lines); }
  }

  /** Seconds sent to Deepgram since last time, all connections together. */
  async report(): Promise<void> {
    const total = [...this.voices.values()].reduce((n, v) => n + v.sentMs, 0) + this.gone;
    const seconds = Math.floor((total - this.sentReported) / 1000);
    if (seconds <= 0) return;
    this.sentReported += seconds * 1000;
    try {
      const r = await api<{ capped: boolean }>("POST", "/api/agent/captions/usage", { studioId: this.id, seconds });
      if (r.capped) { log(`studio ${this.id}: today's cap reached`); this.cap(); }
    } catch (err) {
      this.sentReported -= seconds * 1000;
      log(`studio ${this.id}: usage not sent: ${(err as Error).message}`);
    }
  }
  /** Milliseconds sent by mics that have since gone, so they're still counted. */
  gone = 0;

  get isDone() { return this.closed; }

  async stop() {
    if (this.closed) return;
    this.closed = true;
    for (const v of [...this.voices.values()]) v.stop();
    await this.flush();
    await this.report();
    await this.room.disconnect().catch(() => {});
    log(`studio ${this.id}: captions left`);
  }
}

const sessions = new Map<number, Session>();

async function poll() {
  let got: { rooms: RoomPass[]; off?: number[]; capped?: boolean; sure?: boolean };
  try {
    got = await api("GET", "/api/agent/captions/rooms");
  } catch (err) {
    // A failed poll is never read as "off air"; the cap still holds through the usage reports.
    log(`poll failed: ${(err as Error).message}`);
    return;
  }
  const want = new Map(got.rooms.map((r) => [r.studioId, r]));
  const off = new Set(got.off ?? []);
  for (const [id, s] of sessions) {
    if (s.isDone) { sessions.delete(id); continue; }
    if (got.capped || off.has(id)) { sessions.delete(id); await s.stop(); continue; }
    if (want.has(id)) { s.missed = 0; continue; }
    // LiveKit answered and the studio isn't recording or live: leave now (it bills by the second).
    if (got.sure || ++s.missed >= MISSES_TO_LEAVE) { sessions.delete(id); await s.stop(); }
  }
  if (got.capped) return;
  for (const pass of got.rooms) {
    const cur = sessions.get(pass.studioId);
    if (cur) { cur.update(pass); continue; }
    const s = new Session(pass);
    sessions.set(pass.studioId, s);
    try { await s.start(pass); } catch (err) { log(`studio ${pass.studioId}: couldn't join: ${(err as Error).message}`); sessions.delete(pass.studioId); await s.stop(); }
  }
}

async function main() {
  if (!AGENT_TOKEN) { console.error("No AGENT_TOKEN."); process.exit(1); }
  log(`Live captions worker watching ${API_BASE}, every ${POLL_MS / 1000}s (and on change, checked every ${REV_MS / 1000}s)`);
  await api("POST", "/api/agent/worker-note", { text: `${process.env.WORKER_NAME || "local"}: captions worker started` }).catch(() => {});
  let stopping = false;
  const quit = async () => {
    if (stopping) return;
    stopping = true;
    log("stopping");
    await Promise.all([...sessions.values()].map((s) => s.stop()));
    await dispose().catch(() => {});
    process.exit(0);
  };
  process.on("SIGTERM", () => void quit());
  process.on("SIGINT", () => void quit());
  setInterval(() => { for (const s of sessions.values()) void s.flush(); }, 5_000);
  setInterval(() => { for (const s of sessions.values()) void s.report(); }, 60_000);
  // Ask for the rooms every 15 s, and at once whenever the API's mark moves (a recording or live stream started or
  // stopped, or captions were switched), read every 2 s.
  let rev: string | null = null;
  let last = 0;
  for (;;) {
    let moved = false;
    try {
      const r = await api<{ rev: string }>("GET", "/api/agent/captions/rev");
      moved = rev !== null && r.rev !== rev;
      rev = r.rev;
    } catch { /* the regular poll still runs */ }
    if (moved || Date.now() - last >= POLL_MS) {
      last = Date.now();
      await poll();
    }
    await new Promise((r) => setTimeout(r, REV_MS));
  }
}

void main();
