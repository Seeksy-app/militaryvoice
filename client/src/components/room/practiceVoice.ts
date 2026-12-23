// The talking practice guest's loop, on the host's own page (approved plan, 19 Dec 2026).
//
// It listens to its own copy of the host's mic (not the track sent to the room), cuts a turn after 0.9 s of quiet,
// sends it to /api/practice/turn, then plays the guest's reply through an <audio> element here. Nothing is published
// to the room, so the recording, the live show and real guests never hear the guest. While the guest talks it stops
// listening, so the guest's voice coming out of speakers isn't taken for the host.
// The conversation lives here only; Save downloads it to the host's computer.
import { useSyncExternalStore } from "react";

export type PracticePhase = "idle" | "ready" | "starting" | "listening" | "thinking" | "speaking" | "paused" | "ended" | "error";
export type PracticeLine = { who: "host" | "guest"; text: string };
export type PracticeView = { phase: PracticePhase; lines: PracticeLine[]; guest: { id: string; name: string; face: string } | null; endsAt: number; minutesLeft: number | null; message: string };

const QUIET_MS = 900;
const VOICE_LEVEL = 0.018;
const TURN_MAX_MS = 60_000;

let view: PracticeView = { phase: "idle", lines: [], guest: null, endsAt: 0, minutesLeft: null, message: "" };
const subs = new Set<() => void>();
const set = (v: Partial<PracticeView>) => { view = { ...view, ...v }; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const usePracticeTalk = (): PracticeView => useSyncExternalStore(subscribe, () => view);
export const practiceTalkView = () => view;

let token = "";
let notes = "";
let mic: MediaStream | null = null;
let ctx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let rec: MediaRecorder | null = null;
let player: HTMLAudioElement | null = null;
let timer: number | undefined;
let clock: number | undefined;
let run = 0; // bumps on stop, so late replies from an ended go are dropped
let paused = false; // backstage: nothing is sent and the guest's voice is muted
let hushed = false; // Mute on the guest's card: not heard, but the talk goes on

const post = async (url: string, body: unknown): Promise<Response> =>
  fetch(url, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const level = (): number => {
  if (!analyser) return 0;
  const buf = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(buf);
  let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  return Math.sqrt(sum / buf.length);
};
const toBase64 = async (b: Blob): Promise<string> => {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
  return btoa(s);
};
const recType = () => ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)) ?? "";

/** Listen for one host turn: from now until 0.9 s of quiet after they've spoken. */
function listen(mine: number) {
  if (mine !== run || !mic) return;
  if (paused) { set({ phase: "paused" }); return; }
  set({ phase: "listening" });
  const type = recType();
  const chunks: Blob[] = [];
  rec = new MediaRecorder(mic, type ? { mimeType: type } : undefined);
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  let spoke = false, quietSince = 0;
  const began = Date.now();
  rec.onstop = () => {
    window.clearInterval(timer);
    if (mine !== run) return;
    if (!spoke) return listen(mine); // nothing said: keep the recording short and start again
    void turn(mine, new Blob(chunks, { type: rec?.mimeType || type || "audio/webm" }));
  };
  rec.start(250);
  timer = window.setInterval(() => {
    const loud = level() > VOICE_LEVEL, t = Date.now();
    if (loud) { spoke = true; quietSince = 0; } else if (spoke && !quietSince) quietSince = t;
    const done = spoke && quietSince && t - quietSince >= QUIET_MS;
    if (done || t - began >= (spoke ? TURN_MAX_MS : 30_000)) { window.clearInterval(timer); if (rec?.state === "recording") rec.stop(); }
  }, 50);
}

async function turn(mine: number, audio: Blob) {
  set({ phase: "thinking" });
  const history = view.lines.map((l) => ({ role: l.who === "host" ? "user" : "assistant", content: l.text }));
  const r = await post("/api/practice/turn", { token, audio: await toBase64(audio), type: audio.type, history, notes }).catch(() => null);
  if (mine !== run) return;
  const j = r ? await r.json().catch(() => ({})) : {};
  if (j.token) token = j.token;
  if (typeof j.minutesLeft === "number") set({ minutesLeft: j.minutesLeft });
  if (!r || !r.ok) {
    if (j.ended) return end(j.message || "That's the end of this practice.");
    set({ message: j.message || "Something went wrong. Keep talking." });
    return listen(mine);
  }
  if (!j.heard) return listen(mine);
  set({ lines: [...view.lines, { who: "host", text: j.heard }, ...(j.reply ? [{ who: "guest" as const, text: j.reply }] : [])], message: "" });
  // Backstage: the reply goes in the transcript, but no voice is made for it (nobody would hear it).
  if (j.reply && !paused) await say(mine, j.reply);
  if (mine !== run) return;
  // The crisis step-out (server sends PRACTICE_CRISIS_LINE whole): it stays in the transcript and the practice stops.
  if (typeof j.reply === "string" && j.reply.startsWith(CRISIS_START)) return end(CRISIS_ENDED);
  if (j.ended) return end("You've used this month's practice time.");
  listen(mine);
}

/** The guest's voice, on this page only. */
async function say(mine: number, text: string) {
  set({ phase: "speaking" });
  const r = await post("/api/practice/speak", { token, text }).catch(() => null);
  if (mine !== run || !r?.ok) return;
  const url = URL.createObjectURL(await r.blob());
  if (mine !== run) { URL.revokeObjectURL(url); return; }
  player = new Audio(url);
  player.muted = paused || hushed;
  await new Promise<void>((done) => {
    if (!player) return done();
    player.onended = () => done();
    player.onerror = () => done();
    player.play().catch(() => done());
  });
  URL.revokeObjectURL(url);
  player = null;
}

type StartOpts = { persona: string; notes?: string; deviceId?: string };
let pending: StartOpts | null = null;

/** The guest is in the studio but nothing has started (Andrew, 20 Dec: "add a start conversation button"): no mic,
 *  nothing sent, no minutes counted, until beginPractice(). */
export async function readyPractice(o: StartOpts, guest: { id: string; name: string; face: string }, minutesLeft: number | null): Promise<void> {
  await stopPractice();
  pending = o;
  set({ phase: "ready", lines: [], message: "", guest, endsAt: 0, minutesLeft });
}

/** Start conversation: the go (and its minutes) starts now. */
export function beginPractice(): Promise<{ ok: boolean; message?: string }> {
  return pending ? startPractice(pending) : Promise.resolve({ ok: false });
}

/** Start a go with a guest: {persona, notes?, deviceId?} (the host's chosen mic). */
export async function startPractice(o: StartOpts): Promise<{ ok: boolean; message?: string }> {
  const guest = view.guest;
  await stopPractice();
  const mine = ++run;
  // The guest picked on the start card stays in view while it starts (and on an error, so the card can say why).
  set({ phase: "starting", lines: [], message: "", guest });
  const r = await post("/api/practice/start", { persona: o.persona }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r?.ok) { set({ phase: "error", message: j.message || "Practice isn't available just now." }); return { ok: false, message: j.message }; }
  token = j.token; notes = (o.notes ?? "").slice(0, 2000);
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { ...(o.deviceId ? { deviceId: { exact: o.deviceId } } : {}), echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    set({ phase: "error", message: "We couldn't use your microphone." });
    void post("/api/practice/end", { token });
    return { ok: false };
  }
  if (mine !== run) return { ok: false };
  ctx = new AudioContext();
  analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  ctx.createMediaStreamSource(mic).connect(analyser);
  const endsAt = Date.now() + Number(j.seconds || 0) * 1000;
  set({ guest: j.persona, endsAt, minutesLeft: j.minutesLeft ?? null });
  clock = window.setInterval(() => { if (Date.now() >= endsAt) end("That's the end of this practice."); }, 1000);
  listen(mine);
  return { ok: true };
}

/** The practice stopped after the guest stepped out with the Veterans Crisis Line (the line itself is in the transcript). */
export const CRISIS_ENDED = "crisis";
const CRISIS_START = "I'm going to step out of the practice for a moment.";

/** Show the end card (End pressed: stopPractice leaves the phase at idle, but the host still gets Save). */
export function markEnded(message: string): void {
  if (view.guest) set({ phase: "ended", message });
}

/** Done: clear the conversation from the page (nothing of it is kept anywhere). */
export function closePractice(): void {
  hushed = false; // the next guest starts heard
  pending = null;
  set({ phase: "idle", lines: [], guest: null, endsAt: 0, message: "" });
}

function end(message: string) {
  void stopPractice().then(() => set({ phase: "ended", message }));
}

/** Backstage pauses the talk (UI/UX, 19 Dec): what the host says isn't sent and the guest's voice is muted. A reply
 *  already on its way finishes silently, and one that comes back while paused gets no voice. On stage again, it
 *  listens. The go's time keeps running. */
export function pausePractice(v: boolean): void {
  if (paused === v) return;
  paused = v;
  // A reply already playing stays muted to its end; the next turn is heard.
  if (player && v) player.muted = true;
  if (v) {
    window.clearInterval(timer);
    if (rec && rec.state !== "inactive") { rec.onstop = null; rec.stop(); }
    rec = null;
    if (view.phase === "listening") set({ phase: "paused" });
  } else if (view.phase === "paused") listen(run);
}

/** Mute on the guest's card (Andrew via PM, 23 Dec: mute works on the guest's tile): you don't hear them, the talk goes on
 *  and what they say still shows in the transcript. */
export function hushPractice(v: boolean): void {
  if (hushed === v) return;
  hushed = v;
  if (player) player.muted = paused || hushed;
  subs.forEach((f) => f());
}
export const usePracticeHushed = (): boolean => useSyncExternalStore(subscribe, () => hushed);

/** Stop everything at once: mic copy, the guest's voice, timers. Record and Go live call this first. */
export async function stopPractice(): Promise<void> {
  run++;
  // paused isn't reset here: the tile's backstage state owns it (a new go started while backstage stays paused).
  window.clearInterval(timer); window.clearInterval(clock);
  if (rec && rec.state !== "inactive") { rec.onstop = null; rec.stop(); }
  rec = null;
  if (player) { player.pause(); player.src = ""; player = null; }
  mic?.getTracks().forEach((t) => t.stop()); mic = null;
  analyser = null;
  if (ctx) { void ctx.close().catch(() => {}); ctx = null; }
  if (token) { const t = token; token = ""; await post("/api/practice/end", { token: t }).then((r) => r.json()).then((j) => { if (typeof j?.minutesLeft === "number") set({ minutesLeft: j.minutesLeft }); }).catch(() => {}); }
  // Ready stays ready (Start conversation goes from ready to starting without the card blinking away).
  if (view.phase !== "idle" && view.phase !== "ready" && view.phase !== "ended" && view.phase !== "error") set({ phase: "idle" });
}

/** Save: the conversation as a text file on the host's computer (nothing is kept on our side). */
export function downloadPractice(): void {
  const name = view.guest?.name || "Guest";
  const text = view.lines.map((l) => `${l.who === "host" ? "You" : name}: ${l.text}`).join("\n\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = `practice-with-${name.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
