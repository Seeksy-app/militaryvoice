import "@livekit/components-styles";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRadioSwitch } from "@/lib/radioSwitch";
import { ControlBar, GridLayout, LiveKitRoom, ParticipantTile, RoomAudioRenderer, useLocalParticipant, useMaybeTrackRefContext, useRemoteParticipants, useRoomContext, useTracks, type LocalUserChoices } from "@livekit/components-react";
import { ConnectionState, LocalAudioTrack, LocalVideoTrack, MediaDeviceFailure, RoomEvent, Track, type RemoteParticipant, type Room } from "livekit-client";
import { fromCaptioner } from "@/components/captions/LiveCaptions";
import { Check, CircleAlert, Clapperboard, Copy, Loader2, LogIn, Mic, MicOff, Radio, Square, Timer, Upload, Video, VideoOff } from "lucide-react";
import { apiRequest, getQueryFn } from "@/lib/queryClient";
import { RadioStreamIn } from "@/components/RadioStreamIn";
import { RadioCheckIn, camConstraints, micConstraints } from "@/components/room/RadioCheckIn";
import { BlockedHelp, blockedBySystem } from "@/components/room/blocked";
import { mediaProblem } from "@/components/room/CheckIn";
import { readBlur, saveBlur, useBlur } from "@/components/room/blur";
import { durationOf, uploadToStorage } from "@/lib/upload";

// MilitaryVoices Radio booth: one booking's own simple studio. Check the
// camera and mic, wait with a countdown, go on air on the clock, see the time
// left. The day's room is shared with every booking, so this page only shows
// and plays the people on this booking (their signupId attribute); the
// station's intro and outro play on air around them (see Program.tsx).

type Vod = { format: "live" | "recorded"; state: "none" | "checking" | "ready" | "refused"; fileName: string; durationSec: number; maxSec: number; reason: string; changesCloseAtUtc: string };
type Info = { photo?: string; vod?: Vod | null; clip?: { ready: boolean; playing: boolean; durationSec: number; startedAtMs: number } | null; signupId: number; role: "host" | "guest" | "admin"; show: string; host: string; day: string; startAtUtc: string; endAtUtc: string; onAirAtUtc: string; offAirAtUtc: string; opensAtUtc: string; closesAtUtc: string; guestLink: string; ready: boolean; anytime?: boolean; endedAtUtc?: string; next?: { show: string; host: string; startAtUtc: string } | null };

const ET = "America/New_York";
const hm = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: ET, hour: "numeric", minute: "2-digit" });
/** 4:12 under an hour; "2 h 10 min" (or "3 days") further out, where seconds are noise. */
const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s >= 2 * 86_400) return `${Math.floor(s / 86_400)} days`;
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const say = (e: unknown) => ((e as Error).message ?? "").replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, "") || "Try again in a moment.";

function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  return now;
}

/** A clock face: hours, minutes and seconds, each with its word under it, ticking every second. */
function Clock({ ms, big = true }: { ms: number; big?: boolean }) {
  const t = Math.max(0, Math.ceil(ms / 1000));
  const parts = [["hours", Math.floor(t / 3600)], ["minutes", Math.floor((t % 3600) / 60)], ["seconds", t % 60]] as const;
  const dot = big ? "h-2 w-2" : "h-1.5 w-1.5";
  return (
    <div className="flex items-start justify-center gap-2 font-black tabular-nums leading-none" role="timer" aria-label={`${parts[0][1]} hours ${parts[1][1]} minutes ${parts[2][1]} seconds`}>
      {parts.map(([word, n], i) => (
        <div key={word} className="flex items-start gap-2">
          {i > 0 && <span className={`flex flex-col gap-2 ${big ? "mt-[1.9rem] lg:mt-[2.4rem]" : "mt-[0.95rem]"}`} aria-hidden><i className={`${dot} rounded-full bg-white/55`} /><i className={`${dot} rounded-full bg-white/55`} /></span>}
          <div className="flex flex-col items-center">
            <span className={big ? "text-[4.4rem] tracking-tight [text-shadow:0_0_24px_rgba(255,255,255,0.25)] lg:text-[5.4rem]" : "text-[2.6rem] lg:text-[3rem]"}>{String(n).padStart(2, "0")}</span>
            <span className={`${big ? "mt-1.5 text-[11px] lg:text-xs" : "mt-1 text-[10px]"} font-bold uppercase tracking-[0.14em] text-white/60`}>{word}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Where they are against the clock: a rail down the right with the countdown at the top where it can't be missed
 * (it is radio, so the picture matters little and the clock matters most). On a phone it runs across the top.
 * On air, the big clock counts DOWN the time left; the time already used counts UP in the green card below.
 * Design: Andrew's mockup, 15 Nov 2026 (dark navy glass, red ON AIR segment, green time-so-far card, red stop button).
 */
function Rail({ info, shift = 0, onEnd, error = "" }: { info: Info; shift?: number; onEnd?: () => Promise<void>; error?: string }) {
  const [asking, setAsking] = useState(false);
  const [ending, setEnding] = useState(false);
  const now = useNow() + shift;
  const on = Date.parse(info.onAirAtUtc), off = Date.parse(info.offAirAtUtc), start = Date.parse(info.startAtUtc), end = Date.parse(info.endAtUtc);
  const left = off - now;
  // The pill is a two-part switch: the state on the left (red when on air), what the clock means on the right.
  let seg = "bg-white/15 text-white", word = "", what = "", small = "", ms = 0, clock = true;
  let pct = -1;
  if (now < start) { word = "Soon"; what = "On air in"; ms = on - now; small = `The station's intro starts at ${hm(info.startAtUtc)} ET, then you're live at ${hm(info.onAirAtUtc)}.`; }
  else if (now < on) { seg = "bg-gradient-to-b from-[#f7b733] to-[#d98b0a] text-[#1a1200]"; word = "Intro"; what = "Live in"; ms = on - now; small = "Get ready: you're next."; }
  else if (now < off) {
    seg = "bg-gradient-to-b from-[#f0434b] to-[#c8151c] text-white shadow-[0_0_18px_rgba(237,28,36,0.55)]";
    word = "On air"; what = "Time left"; ms = left;
    pct = Math.min(100, Math.max(0, ((now - on) / (off - on)) * 100));
    small = left <= 30_000 ? "Say goodbye now: the outro is about to play." : left <= 120_000 ? "Two minutes: start wrapping up." : left <= 300_000 ? "Five minutes left." : `You're live until ${hm(info.offAirAtUtc)} ET.`;
  }
  else if (now < end) { seg = "bg-gradient-to-b from-[#34d058] to-[#16a34a] text-white"; word = "Off air"; what = "Thank you"; clock = false; small = "The station's outro is playing. Stay as long as you like, or leave below."; }
  else { seg = "bg-gradient-to-b from-[#34d058] to-[#16a34a] text-white"; word = "Done"; what = "Thank you"; clock = false; small = "You can close this tab."; }
  const onAir = now >= on && now < off;
  // The rail flashes three times, and stops, at five minutes, three, one, and thirty seconds left.
  const leftSec = Math.ceil(left / 1000);
  const flash = onAir && [300, 180, 60, 30].some((t) => leftSec <= t && leftSec > t - 2);
  return (
    <aside className="relative flex shrink-0 flex-col justify-start gap-4 overflow-hidden bg-[linear-gradient(180deg,#0b1d4a_0%,#071331_55%,#040b22_100%)] px-5 pb-8 pt-6 text-center text-white lg:w-[30rem] lg:gap-6 lg:px-8 lg:pt-9" data-testid="booth-status" data-flashing={flash || undefined}>
      <style>{`@keyframes mv-flash{0%,100%{opacity:0}35%{opacity:.75}} .mv-flash{animation:mv-flash .6s ease-in-out 3}`}</style>
      {/* The arc of light over the top, and the waves under the bottom */}
      <svg className="pointer-events-none absolute inset-x-0 top-0 h-40 w-full" viewBox="0 0 480 160" preserveAspectRatio="none" aria-hidden>
        <defs><linearGradient id="mvArc" x1="0" x2="1"><stop offset="0" stopColor="#2f6bff" stopOpacity="0.9" /><stop offset="0.55" stopColor="#2f6bff" stopOpacity="0.15" /><stop offset="1" stopColor="#ff3b3b" stopOpacity="0.95" /></linearGradient></defs>
        <path d="M-10 160 C 40 20, 440 20, 490 160" fill="none" stroke="url(#mvArc)" strokeWidth="2.5" style={{ filter: "drop-shadow(0 0 8px rgba(80,120,255,0.6))" }} />
      </svg>
      <svg className="pointer-events-none absolute inset-x-0 bottom-0 h-40 w-full" viewBox="0 0 480 160" preserveAspectRatio="none" aria-hidden>
        <defs><linearGradient id="mvWave" x1="0" x2="1"><stop offset="0" stopColor="#1b4fd8" stopOpacity="0.1" /><stop offset="0.5" stopColor="#4aa3ff" stopOpacity="0.9" /><stop offset="1" stopColor="#2f6bff" stopOpacity="0.15" /></linearGradient></defs>
        <path d="M0 120 C 90 70, 170 150, 260 105 S 420 60, 480 90" fill="none" stroke="url(#mvWave)" strokeWidth="2" />
        <path d="M0 135 C 100 95, 180 160, 270 125 S 420 85, 480 110" fill="none" stroke="url(#mvWave)" strokeWidth="1.2" opacity="0.6" />
      </svg>
      {flash && <div className="mv-flash pointer-events-none absolute inset-0 z-20 bg-[#ED1C24]" aria-hidden />}

      <div className="relative z-10 mx-auto inline-flex items-stretch overflow-hidden rounded-full border border-white/25 bg-white/[0.06] text-sm font-extrabold uppercase tracking-[0.14em] lg:text-base">
        <span className={`flex items-center gap-2 rounded-full px-5 py-2.5 ${seg}`}>{onAir && <Radio className="h-4 w-4 animate-pulse" />}{word}</span>
        <span className="flex items-center px-5 text-white/75">{what}</span>
      </div>

      <div className="relative z-10">{clock ? <Clock ms={ms} /> : <p className="py-4 text-6xl font-black leading-none lg:text-7xl">Thank you</p>}</div>

      {onAir && (
        <div className="relative z-10 mx-auto w-full max-w-sm rounded-2xl border border-[#4ade80]/50 bg-gradient-to-b from-[#14532d]/80 to-[#0b2b1a]/85 px-4 py-4 shadow-[0_0_30px_rgba(74,222,128,0.12)]">
          <p className="flex items-center justify-center gap-2 text-xs font-extrabold uppercase tracking-[0.14em] text-white/90 lg:text-sm"><Mic className="h-4 w-4" />Time on air so far</p>
          <div className="mt-2"><Clock ms={now - on} big={false} /></div>
          {pct >= 0 && <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-gradient-to-r from-[#65e34a] to-[#9be04a]" style={{ width: `${pct}%` }} /></div>}
        </div>
      )}

      <div className="relative z-10 flex items-center gap-3 text-lg font-semibold lg:text-xl">
        <span className="h-px flex-1 bg-white/20" />
        {onAir && <Timer className="h-5 w-5 shrink-0 text-white/80" />}
        <span>{small}</span>
        <span className="h-px flex-1 bg-white/20" />
      </div>

      {info.next && (
        <p className="relative z-10 text-center text-base font-semibold text-white/80 lg:text-lg" data-testid="booth-up-next">
          <span className="font-extrabold uppercase tracking-[0.14em] text-[#F0A71F]">Up next on the station</span><br />
          {hm(info.next.startAtUtc)} ET · {info.next.show}{info.next.host && info.next.host !== info.next.show ? `, with ${info.next.host}` : ""}
        </p>
      )}

      {error && <p className="relative z-10 mx-auto max-w-sm rounded-xl bg-black/40 px-3 py-2 text-sm font-semibold text-[#ffb4b4]" role="alert">{error}</p>}
      {onAir && onEnd && (asking ? (
        <div className="relative z-10 mx-auto flex w-full max-w-sm flex-col gap-2 rounded-2xl border border-white/20 bg-black/35 p-3" data-testid="booth-end-confirm">
          <p className="text-sm font-bold">End your show now? The station plays your outro right away.</p>
          <div className="flex gap-2">
            <button type="button" disabled={ending} onClick={() => { setEnding(true); void onEnd().finally(() => { setEnding(false); setAsking(false); }); }} className="flex-1 rounded-full bg-gradient-to-b from-[#f0434b] to-[#b3121a] px-4 py-2.5 text-sm font-extrabold text-white">{ending ? "Ending…" : "Yes, end it"}</button>
            <button type="button" onClick={() => setAsking(false)} className="flex-1 rounded-full border border-white/50 px-4 py-2.5 text-sm font-bold text-white">Keep going</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className="relative z-10 mx-auto inline-flex items-center gap-3 rounded-full border border-white/30 bg-gradient-to-b from-[#f0434b] to-[#b3121a] px-8 py-3.5 text-base font-extrabold text-white shadow-[0_8px_26px_rgba(237,28,36,0.4)] hover:brightness-110 lg:text-lg" data-testid="booth-end"><Square className="h-5 w-5 fill-white" />End my show early</button>
      ))}
    </aside>
  );
}


/** A camera or mic that wouldn't start, as the room reported it: which one (when it said) and the browser's error. */
export type DeviceFail = { kind?: MediaDeviceKind; name?: string; message?: string };
/** The room's failure code as the browser's own error name. */
const failName = (f?: MediaDeviceFailure) => (f === MediaDeviceFailure.PermissionDenied ? "NotAllowedError" : f === MediaDeviceFailure.NotFound ? "NotFoundError" : "NotReadableError");
/**
 * Why a camera or mic didn't start, in plain words. Blocked by the browser or the computer: exactly how to unblock it
 * (PM, 10 Dec), with the Chrome picture.
 */
const whyNot = (e: { name?: string; message?: string }, cam: boolean): ReactNode =>
  e.name === "NotAllowedError" ? <BlockedHelp blocked={{ mic: !cam, cam, system: blockedBySystem(e) }} /> : mediaProblem(e);
/** Errors that come from a camera or mic, not from the connection. */
const MEDIA_ERRORS = ["NotAllowedError", "NotFoundError", "NotReadableError", "OverconstrainedError", "AbortError", "SecurityError", "DevicesNotFoundError", "TrackStartError"];
export const isMediaError = (e: unknown) => MEDIA_ERRORS.includes((e as { name?: string })?.name ?? "");

/**
 * One bar about the host's own mic (PM, 10 Dec, after Frank's show went out silent): red when listeners can't hear them on
 * air, amber before. `pulse` makes an on-air red bar hard to miss.
 */
export function MicBar({ tone, pulse = false, title, reason, action, onAction, busy = false, kind = "mic" }: { tone: "red" | "amber"; pulse?: boolean; title: string; reason?: ReactNode; action?: string; onAction?: () => void; busy?: boolean; kind?: "mic" | "cam" }) {
  const look = tone === "red" ? "border-[#ED1C24] bg-[#ED1C24]/25" : "border-[#F0A71F] bg-[#F0A71F]/15";
  return (
    <div className={`mx-4 mb-2 flex flex-col gap-3 rounded-xl border-2 px-4 py-3 text-white sm:flex-row sm:items-center sm:justify-between ${look} ${pulse ? "mv-mic-pulse" : ""}`} role="alert" data-testid="booth-mic-bar" data-tone={tone}>
      {pulse && <style>{"@keyframes mv-mic-pulse{0%,100%{box-shadow:0 0 0 0 rgba(237,28,36,.75)}50%{box-shadow:0 0 0 8px rgba(237,28,36,0)}}.mv-mic-pulse{animation:mv-mic-pulse 1.4s ease-in-out infinite}@media (prefers-reduced-motion:reduce){.mv-mic-pulse{animation:none}}"}</style>}
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {kind === "cam" ? <VideoOff className="mt-0.5 h-6 w-6 shrink-0" aria-hidden /> : <MicOff className="mt-0.5 h-6 w-6 shrink-0" aria-hidden />}
        <div className="min-w-0">
          <p className="text-base font-bold [text-wrap:balance] lg:text-lg">{title}</p>
          {reason && <div className="mt-0.5 text-sm text-white/85 [text-wrap:pretty]">{reason}</div>}
        </div>
      </div>
      {action && onAction && (
        <button type="button" disabled={busy} onClick={onAction} className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-extrabold text-[#000741] hover:bg-white/90 disabled:opacity-60 sm:w-auto sm:py-2" data-testid="booth-mic-fix">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : kind === "cam" ? <Video className="h-4 w-4" aria-hidden /> : <Mic className="h-4 w-4" aria-hidden />}{action}
        </button>
      )}
    </div>
  );
}

/** Below this (raw RMS of the mic's samples) we count it as silence: a dead or wrong mic, not a quiet room. */
const QUIET = 0.004;

/**
 * Watches the host's own mic in the room and says so when listeners can't hear them: the mic didn't start (with the plain
 * reason and Try again), the mic is off or muted (amber before air, red and pulsing on air), or the mic is on but has
 * sent nothing for 20 seconds on air (likely the wrong mic). The camera gets a quiet note when it didn't start.
 */
function MicGuard({ info, shift = 0, fail, onFixed, micId, camWanted }: { info: Info; shift?: number; fail: DeviceFail | null; onFixed: () => void; micId?: string; camWanted: boolean }) {
  const { localParticipant, microphoneTrack, isCameraEnabled, lastMicrophoneError, lastCameraError } = useLocalParticipant();
  const now = useNow() + shift;
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState<{ name?: string; message?: string } | null>(null);
  const [quietMs, setQuietMs] = useState(0);
  // The mic takes a moment to start after going in: no "your mic is off" until then (a real failure still shows at once).
  const [settled, setSettled] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setSettled(true), 4000); return () => window.clearTimeout(t); }, []);
  const sent = !!microphoneTrack && !microphoneTrack.isMuted;
  const media = microphoneTrack?.track?.mediaStreamTrack;
  // The level of what's actually being sent, a few times a second. Any sound resets the count.
  useEffect(() => {
    setQuietMs(0);
    if (!media || !sent) return;
    let ctx: AudioContext | null = null;
    try { ctx = new AudioContext(); } catch { return; }
    void ctx.resume().catch(() => {});
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    ctx.createMediaStreamSource(new MediaStream([media])).connect(an);
    const buf = new Float32Array(an.fftSize);
    let loud = Date.now();
    const t = window.setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      if (Math.sqrt(sum / buf.length) > QUIET) loud = Date.now();
      setQuietMs(Date.now() - loud);
    }, 500);
    return () => { window.clearInterval(t); void ctx?.close(); };
  }, [media, sent]);
  const on = Date.parse(info.onAirAtUtc), off = Date.parse(info.offAirAtUtc);
  if (now >= off) return null;
  const live = now >= on;
  const micErr = retry ?? lastMicrophoneError ?? (fail && fail.kind !== "videoinput" ? fail : null);
  const camErr = camWanted && !isCameraEnabled ? (lastCameraError ?? (fail?.kind === "videoinput" ? fail : null)) : null;
  const micFail = micErr ? whyNot(micErr, false) : null;
  const camFail = camErr ? whyNot(camErr, true) : null;
  const turnOn = async (cam = false) => {
    setBusy(true); setRetry(null);
    try {
      if (cam) await localParticipant.setCameraEnabled(true);
      else await localParticipant.setMicrophoneEnabled(true, micId ? { deviceId: micId } : undefined);
      onFixed();
    } catch (e) { if (!cam) setRetry({ name: (e as Error).name, message: (e as Error).message }); } finally { setBusy(false); }
  };
  const camBar = camFail ? <MicBar kind="cam" tone="amber" title="Your camera didn't start, so you're audio only." reason={camFail} action="Try again" onAction={() => void turnOn(true)} busy={busy} /> : null;
  if (!sent && micFail) return <>{<MicBar tone="red" pulse={live} title="Your mic didn't start, so listeners can't hear you." reason={micFail} action="Try again" onAction={() => void turnOn()} busy={busy} />}{camBar}</>;
  if (!sent && settled) return <>{<MicBar tone={live ? "red" : "amber"} pulse={live} title={live ? "Your mic is off. Listeners can't hear you." : `Your mic is off. Turn it on before ${hm(info.onAirAtUtc)} ET so listeners can hear you.`} action="Turn mic on" onAction={() => void turnOn()} busy={busy} />}{camBar}</>;
  if (!sent) return camBar;
  if (live && now - on >= 20_000 && quietMs >= 20_000) return <>{<MicBar tone="red" title="We can't hear anything from your mic. Check it's the right one." reason="Pick your mic with the arrow next to the mic button below." />}{camBar}</>;
  return camBar;
}

/**
 * Tells the host what the audience gets: with the camera on, their video goes out on the station; with it off, listeners
 * see their photo, the show's name and a sound bar. One tap switches. Before they go live it warns, so no one is surprised.
 */
function OnAirNotice({ info, shift = 0 }: { info: Info; shift?: number }) {
  const { localParticipant, isCameraEnabled, microphoneTrack } = useLocalParticipant();
  const now = useNow() + shift;
  const [busy, setBusy] = useState(false);
  const on = Date.parse(info.onAirAtUtc), off = Date.parse(info.offAirAtUtc);
  if (now >= off) return null;
  // "On air" only when the mic is really being sent (PM, 10 Dec). With it off, the mic bar above says so instead.
  const sent = !!microphoneTrack && !microphoneTrack.isMuted;
  if (!sent && !isCameraEnabled) return null;
  const live = now >= on;
  const toggle = async () => { setBusy(true); try { await localParticipant.setCameraEnabled(!isCameraEnabled); } finally { setBusy(false); } };
  const tone = isCameraEnabled ? (live ? "border-[#ED1C24] bg-[#ED1C24]/20" : "border-[#F0A71F] bg-[#F0A71F]/15") : "border-[#4ade80]/60 bg-[#14532d]/40";
  return (
    <div className={`mx-4 mb-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-white ${tone}`} role="status" data-testid="booth-onair-notice">
      <p className="flex min-w-0 flex-1 items-center gap-3 text-base font-semibold lg:text-lg">
        {isCameraEnabled ? <Video className="h-6 w-6 shrink-0" /> : <VideoOff className="h-6 w-6 shrink-0" />}
        <span>
          {isCameraEnabled
            ? (live ? <><b>Your video is being broadcast right now.</b>{sent ? " For audio only, turn your camera off." : ""}</> : <>Your camera is on. At {hm(info.onAirAtUtc)} ET your video goes out on the station.{sent ? " For audio only, turn it off." : ""}</>)
            : (live ? <><b>You're on air, audio only.</b> Listeners see your photo, your show's name and a sound bar.</> : <>Your camera is off. At {hm(info.onAirAtUtc)} ET you go on air as audio only: listeners see your photo, your show's name and a sound bar.</>)}
        </span>
      </p>
      <button type="button" disabled={busy} onClick={() => void toggle()} className="shrink-0 rounded-full border border-white/60 bg-white/10 px-5 py-2 text-sm font-extrabold hover:bg-white/20 disabled:opacity-60" data-testid="booth-camera-toggle">
        {isCameraEnabled ? "Turn camera off" : "Turn camera on"}
      </button>
    </div>
  );
}

function GuestLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  if (!link) return null;
  return (
    <button type="button" onClick={() => { void navigator.clipboard.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); }}
      className="inline-flex items-center gap-1.5 rounded-full border border-white/25 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/10" data-testid="booth-guest-link">
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copied" : "Copy guest link"}
    </button>
  );
}

/** Only this booking's people: hear and see them, never the next show warming up. */
/** The level of a mic track, 0 to 1, written straight onto an element as --lvl (no re-render each frame). */
function useLevelVar(media: MediaStreamTrack | undefined, el: RefObject<HTMLElement>) {
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    node.style.setProperty("--lvl", "0");
    if (!media) return;
    let ctx: AudioContext | null = null, raf = 0;
    try { ctx = new AudioContext(); } catch { return; }
    void ctx.resume().catch(() => {});
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    an.smoothingTimeConstant = 0.6;
    ctx.createMediaStreamSource(new MediaStream([media])).connect(an);
    const buf = new Float32Array(an.fftSize);
    let shown = 0;
    const tick = () => {
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const l = Math.min(1, Math.sqrt(sum / buf.length) * 6);
      shown = l > shown ? l : shown * 0.88; // quick up, gentle down
      node.style.setProperty("--lvl", shown.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => { cancelAnimationFrame(raf); void ctx?.close(); };
  }, [media, el]);
}

/** Something that hands out the room's data messages: the LiveKit room, or a stand-in when testing. */
type DataSource = Pick<Room, "on" | "off" | "name">;

/**
 * The host's last two lines as listeners get them (Andrew, 10 Dec, "1 + 2", part 2): the booth's captions worker sends
 * { type: "caption", speaker, text, final, role, signupId } on the room's "captions" topic. Only this booking's lines
 * count (a line carrying another booking's signupId is ignored), only on air, and they clear after 15 s of quiet, so
 * nothing stale sits there. No captions, nothing shown.
 */
function useBoothCaptions(room: DataSource | null | undefined, signupId: number, live: boolean) {
  const [lines, setLines] = useState<{ done: string[]; now: string }>({ done: [], now: "" });
  const last = useRef(0);
  useEffect(() => {
    setLines({ done: [], now: "" });
    if (!room || !live) return;
    const on = (payload: Uint8Array, p?: { identity?: string; isAgent?: boolean }, _k?: unknown, topic?: string) => {
      if (topic && topic !== "captions") return;
      if (!fromCaptioner(p, room.name)) return; // only the booth's captioner (it joins hidden, so its lines come with no sender)
      let m: { type?: string; text?: string; final?: boolean; role?: string; signupId?: number | string };
      try { m = JSON.parse(new TextDecoder().decode(payload)); } catch { return; }
      if (m.type !== "caption") return;
      if (m.signupId != null && String(m.signupId) !== String(signupId)) return;
      if (m.role === "guest") return;
      const text = (m.text ?? "").trim();
      if (!text) return;
      last.current = Date.now();
      setLines((l) => (m.final ? { done: [...l.done, text].slice(-2), now: "" } : { ...l, now: text }));
    };
    room.on(RoomEvent.DataReceived, on);
    const t = window.setInterval(() => { if (last.current && Date.now() - last.current > 15_000) { last.current = 0; setLines({ done: [], now: "" }); } }, 2000);
    return () => { room.off(RoomEvent.DataReceived, on); window.clearInterval(t); };
  }, [room, signupId, live]);
  return [...lines.done, ...(lines.now ? [lines.now] : [])].slice(-2);
}

const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "MV";

/**
 * The host's own tile with the camera off (Andrew, 10 Dec, "1 + 2"): the show photo in the middle with a ring that moves
 * with their own mic, so they can see they're being heard, and one line saying where the show stands. When the mic is
 * off or blocked the red bar above speaks, so the ring stays still and the line steps aside.
 */
export function AudioOnlyTile({ info, shift = 0, sent, media, room }: { info: Info; shift?: number; sent: boolean; media?: MediaStreamTrack; room?: DataSource | null }) {
  const ring = useRef<HTMLDivElement>(null);
  useLevelVar(sent ? media : undefined, ring);
  const now = useNow() + shift;
  const on = Date.parse(info.onAirAtUtc), off = Date.parse(info.offAirAtUtc);
  const live = now >= on && now < off;
  const said = useBoothCaptions(room, info.signupId, live);
  const line = !sent ? null : live
    ? <><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#ED1C24] motion-reduce:animate-none" aria-hidden />On air · recording</>
    : now < on ? <>Not on air yet · live at {hm(info.onAirAtUtc)} ET</> : <>Off air</>;
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-10 overflow-hidden bg-[#0b1f4a] p-6 text-white lg:gap-14" data-testid="booth-audio-tile" data-live={live ? "1" : "0"}>
      <p className="flex min-h-[1.5rem] items-center gap-2 text-base font-bold tracking-tight lg:text-lg" aria-live="polite">{line}</p>
      <div className="relative flex items-center justify-center">
        {/* Two thin rings: still at rest, rippling out with the voice. */}
        <div ref={ring} aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute inset-0 rounded-full border-2 border-[#F0A71F]" style={{ transform: "scale(calc(1 + var(--lvl, 0) * .16))", opacity: sent ? 1 : 0.35 }} />
          {sent && <div className="absolute inset-0 rounded-full border-2 border-[#F0A71F]" style={{ transform: "scale(calc(1.06 + var(--lvl, 0) * .34))", opacity: "calc(var(--lvl, 0) * .9)" }} />}
        </div>
        {info.photo
          ? <img src={info.photo} alt="" className="h-32 w-32 rounded-full object-cover lg:h-56 lg:w-56" />
          : <div className="flex h-32 w-32 items-center justify-center rounded-full bg-[#3a4f80] text-4xl font-bold lg:h-56 lg:w-56 lg:text-6xl">{initialsOf(info.show)}</div>}
      </div>
      <p className="max-w-md text-center text-sm font-semibold text-white/75 [text-wrap:balance]">{info.show}</p>
      {/* Room kept for the lines on air, so the photo doesn't jump when the first one arrives. */}
      {live && (
        <div className="min-h-[6.5rem] w-full max-w-xl text-center" data-testid="booth-said">
          {said.length > 0 && <>
            <p className="text-xs font-semibold text-white/50">What listeners hear</p>
            {said.map((t, i) => <p key={`${i}-${t}`} className={`mt-1 text-base leading-snug [text-wrap:balance] lg:text-lg ${i === said.length - 1 ? "text-white" : "text-white/55"}`}>{t}</p>)}
          </>}
        </div>
      )}
    </div>
  );
}

/**
 * After leaving the booth (Andrew, 10 Dec: "we need to add 'goto library'"). The host's recording lands in their Library a
 * few minutes after the show, so that's the way on once the show is over; before then, going back in stays first. Pinned
 * to the whole window so it sits dead centre however wide the screen is.
 */
export function LeftShow({ info, now, onBack }: { info: Info; now: number; onBack: () => void }) {
  // Switching Radio off takes everyone out of the room, so ask again here: while it's off there is no way back in.
  const qc = useQueryClient();
  const off = useRadioSwitch() === "off";
  useEffect(() => {
    const ask = () => void qc.invalidateQueries({ queryKey: ["/api/radio"] });
    ask();
    const t = setInterval(ask, 10_000);
    return () => clearInterval(t);
  }, [qc]);
  const open = !off && now < Date.parse(info.closesAtUtc);
  const over = now >= Date.parse(info.offAirAtUtc);
  const started = now >= Date.parse(info.onAirAtUtc);
  const mine = info.role !== "guest";
  const main = "inline-flex min-h-[44px] items-center justify-center rounded-full bg-white px-6 font-semibold text-[#000741]";
  const quiet = "inline-flex min-h-[44px] items-center justify-center rounded-full px-6 font-semibold text-white ring-1 ring-inset ring-white/40 hover:bg-white/10";
  const library = mine && <a href="/host/dashboard/library" className={over ? main : quiet} data-testid="booth-left-library">Go to my Library</a>;
  const back = open && <button type="button" onClick={onBack} className={over ? "text-sm font-semibold text-white/70 underline underline-offset-4 hover:text-white" : main} data-testid="booth-left-back">Go back in</button>;
  return (
    <div className="fixed inset-0 grid place-items-center overflow-y-auto bg-[#000741] p-6 text-white" data-testid="booth-left">
      <div className="flex w-full max-w-md flex-col items-center gap-5 text-center">
        <p className="text-2xl font-bold [text-wrap:balance]">{off ? "MilitaryVoices Radio is taking a\u00a0break." : over ? "Your Radio show is over" : "You've left your Radio show"}</p>
        {!off && !mine && over && <p className="-mt-2 text-white/75">Thanks for being on the show.</p>}
        {!off && mine && started && <p className="-mt-2 text-white/75 [text-wrap:balance]">{over ? "Your recording will be in your Library in a few minutes." : "Your recording will be in your Library a few minutes after the show."}</p>}
        {over
          ? <div className="flex flex-col items-center gap-4">{library}{back}</div>
          : <div className="flex w-full flex-col items-stretch gap-3 sm:w-auto sm:flex-row sm:items-center sm:justify-center">{back}{library}</div>}
      </div>
    </div>
  );
}

/** One tile on the stage: the host's own camera-off tile gets the photo and sound ring, every other tile is LiveKit's. */
function StageTile({ info, shift, mineOnly }: { info: Info; shift: number; mineOnly: boolean }) {
  const ref = useMaybeTrackRefContext();
  const { microphoneTrack, isCameraEnabled } = useLocalParticipant();
  const room = useRoomContext();
  if (!mineOnly || !ref?.participant.isLocal || isCameraEnabled) return <ParticipantTile />;
  const sent = !!microphoneTrack && !microphoneTrack.isMuted;
  return <AudioOnlyTile info={info} shift={shift} sent={sent} media={microphoneTrack?.track?.mediaStreamTrack} room={room} />;
}

function BookingStage({ signupId, info, shift = 0, watching = false }: { signupId: number; info: Info; shift?: number; watching?: boolean }) {
  const room = useRoomContext();
  const mine = (p: { attributes?: Record<string, string> }) => p.attributes?.signupId === String(signupId);
  const remotes = useRemoteParticipants();
  useEffect(() => {
    const sync = () => room.remoteParticipants.forEach((p: RemoteParticipant) => p.trackPublications.forEach((pub) => pub.setSubscribed(mine(p))));
    sync();
    room.on(RoomEvent.TrackPublished, sync).on(RoomEvent.ParticipantAttributesChanged, sync);
    return () => { room.off(RoomEvent.TrackPublished, sync).off(RoomEvent.ParticipantAttributesChanged, sync); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, remotes.length, signupId]);
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], { onlySubscribed: false })
    .filter((t) => t.participant.isLocal || mine(t.participant as unknown as { attributes?: Record<string, string> }));
  return (
    <>
      <GridLayout tracks={tracks} style={{ height: "100%" }}><StageTile info={info} shift={shift} mineOnly={!watching} /></GridLayout>
      <RoomAudioRenderer />
    </>
  );
}


/**
 * "Show a clip": the host uploads a video ahead of time (it waits in the booth), then presses Play when they are ready.
 * It plays full screen on air with its sound until it ends or they press Stop.
 */
function ClipBar({ id, g, clip, onChange }: { id: string; g: string; clip?: Info["clip"]; onChange: () => void }) {
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState("");
  const inp = useRef<HTMLInputElement>(null);
  const rehearse = async () => {
    if (preview) { setPreview(""); return; }
    setErr("");
    try { const r = (await (await apiRequest("GET", `/api/booth/${id}/clip/preview${g ? `?g=${encodeURIComponent(g)}` : ""}`)).json()) as { url: string }; setPreview(r.url); } catch (e) { setErr(say(e)); }
  };
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.max(0, Math.round(sec) % 60)).padStart(2, "0")}`;
  const endAt = clip?.playing ? clip.startedAtMs + clip.durationSec * 1000 : 0;
  const playing = !!clip && clip.playing && Date.now() < endAt;
  const post = async (path: string, body: Record<string, unknown> = {}) => { setErr(""); setBusy(true); try { await apiRequest("POST", `/api/booth/${id}/clip${path}`, { g: g || undefined, ...body }); onChange(); } catch (e) { setErr(say(e)); } finally { setBusy(false); } };
  const upload = async (file: File) => {
    setErr("");
    try {
      const sec = await durationOf(file).catch(() => 0);
      if (!(sec > 0)) throw new Error("We couldn't read that video. Try an MP4.");
      const key = await uploadToStorage(file, setPct);
      setPct(null);
      await post("", { key, durationSec: sec });
    } catch (e) { setPct(null); setErr(say(e)); } finally { if (inp.current) inp.current.value = ""; }
  };
  const btn = "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold disabled:opacity-60";
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="booth-clip">
      <input ref={inp} type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" className="hidden" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
      {pct !== null ? (
        <span className={`${btn} border border-white/30 text-white`}><Loader2 className="h-3.5 w-3.5 animate-spin" /> Uploading your clip… {Math.round(pct)}%</span>
      ) : playing ? (
        <>
          <span className={`${btn} bg-[#ed1c24] text-white`}><Clapperboard className="h-3.5 w-3.5" /> {Date.now() < clip!.startedAtMs ? "Clip starting…" : `Clip on air · ${mmss((endAt - Date.now()) / 1000)} left`}</span>
          <button type="button" disabled={busy} onClick={() => void post("/stop")} className={`${btn} border border-white/30 text-white hover:bg-white/10`} data-testid="booth-clip-stop">Stop the clip</button>
        </>
      ) : clip?.ready ? (
        <>
          <button type="button" disabled={busy} onClick={() => void post("/play")} className={`${btn} bg-gradient-to-b from-[#34d058] to-[#16a34a] text-white hover:brightness-110`} data-testid="booth-clip-play"><Clapperboard className="h-3.5 w-3.5" /> Play your clip ({mmss(clip.durationSec)})</button>
          <button type="button" disabled={busy} onClick={() => void rehearse()} className={`${btn} border border-white/30 text-white hover:bg-white/10`} data-testid="booth-clip-preview">{preview ? "Close the preview" : "Rehearse it (only you see it)"}</button>
          <button type="button" disabled={busy} onClick={() => inp.current?.click()} className={`${btn} border border-white/30 text-white hover:bg-white/10`}>Choose another</button>
          <button type="button" disabled={busy} onClick={() => void post("/remove")} className="text-xs font-semibold text-white/70 underline hover:text-white">Remove</button>
        </>
      ) : (
        <button type="button" onClick={() => inp.current?.click()} className={`${btn} border border-white/30 text-white hover:bg-white/10`} data-testid="booth-clip-add"><Clapperboard className="h-3.5 w-3.5" /> Add a clip</button>
      )}
      {err && <span className="text-xs text-red-300">{err}</span>}
      {preview && !playing && (
        <div className="fixed bottom-24 right-4 z-50 w-72 overflow-hidden rounded-xl border border-white/30 bg-black shadow-2xl" data-testid="booth-clip-preview-player">
          <video src={preview} controls autoPlay playsInline className="aspect-video w-full" />
          <p className="px-3 py-1.5 text-[11px] text-white/70">Only you can see and hear this. Use headphones so it doesn't go out through your microphone.</p>
        </div>
      )}
    </div>
  );
}

const dayName = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: ET, weekday: "long" });
const len = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec) % 60).padStart(2, "0")}`;

/**
 * A recorded episode (Radio relaunch, Andrew 1 Dec: "let them upload their media if they are doing VOD"). The host sends
 * the file any day ahead; the VPS checks it and makes the copy that airs. Changes close 30 minutes before their time.
 * States: none, uploading (here), checking, ready, refused. Design: the relaunch booth mockup Andrew approved 1 Dec.
 */
function VodPanel({ id, g, info, onChange }: { id: string; g: string; info: Info; onChange: () => void }) {
  const vod = info.vod!;
  const now = useNow();
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState("");
  const inp = useRef<HTMLInputElement>(null);
  const open = now < Date.parse(vod.changesCloseAtUtc) || info.role === "admin";
  // The emailed host link (?g=) opens the booth without an account, but a file only goes up from a signed-in browser
  // (the upload needs a host session). Say so before they pick a file, and again if the upload is refused (PM, 1 Dec).
  const sess = useQuery<{ email: string } | null>({ queryKey: ["/api/host/session"], queryFn: getQueryFn({ on401: "returnNull" }), retry: false, staleTime: 60_000, enabled: !!g && info.role !== "admin" });
  const [refused401, setRefused401] = useState(false);
  const signIn = !!g && info.role !== "admin" && (refused401 || sess.data === null);
  const signInHref = `/host/dashboard?return=${encodeURIComponent(`/booth/${id}${g ? `?g=${g}` : ""}`)}`;
  const post = async (path: string, body: Record<string, unknown> = {}) => {
    setErr(""); setBusy(true);
    try { await apiRequest("POST", `/api/booth/${id}${path}`, { g: g || undefined, ...body }); onChange(); } catch (e) { setErr(say(e)); } finally { setBusy(false); }
  };
  const upload = async (file: File) => {
    setErr(""); setPreview("");
    try { const key = await uploadToStorage(file, setPct); setPct(null); await post("/recording", { key, fileName: file.name }); }
    catch (e) { setPct(null); if ((e as { status?: number }).status === 401) setRefused401(true); else setErr(say(e)); } finally { if (inp.current) inp.current.value = ""; }
  };
  const listen = async () => {
    if (preview) { setPreview(""); return; }
    setErr("");
    try { const r = (await (await apiRequest("GET", `/api/booth/${id}/recording/preview${g ? `?g=${encodeURIComponent(g)}` : ""}`)).json()) as { url: string }; setPreview(r.url); } catch (e) { setErr(say(e)); }
  };
  const row = (icon: ReactNode, title: string, sub: ReactNode, tone: "" | "ok" | "no" = "") => (
    <div className={`mt-4 flex items-start gap-3 rounded-xl p-4 text-left ${tone === "ok" ? "bg-[#0f3d24] ring-1 ring-inset ring-[#4ade80]/50" : tone === "no" ? "bg-[#3b0d12] ring-1 ring-inset ring-[#f87171]/50" : "bg-white/[0.07]"}`} data-testid={`booth-vod-${tone || "info"}`}>
      {icon}
      <div className="min-w-0"><p className="font-bold">{title}</p><p className="mt-0.5 text-sm text-white/75">{sub}</p></div>
    </div>
  );
  const pick = (big = false) => open && (signIn ? (
    <div className="mt-4 rounded-xl bg-white/[0.07] p-4" data-testid="booth-vod-signin">
      <p className="font-bold">{vod.state === "ready" ? "Sign in to send a different file" : "Sign in to upload your episode"}</p>
      <p className="mt-0.5 text-sm text-white/75 [text-wrap:pretty]">Use the email you booked with. You'll come straight back here.</p>
      <a href={signInHref} className="mt-3 inline-flex items-center gap-2 rounded-full bg-[#F0A71F] px-5 py-2.5 text-sm font-bold text-[#1a1200] hover:bg-[#f5b94a]"><LogIn className="h-4 w-4" />Sign in</a>
    </div>
  ) : (
    <button type="button" disabled={busy} onClick={() => inp.current?.click()}
      className={`inline-flex items-center gap-2 rounded-full bg-[#F0A71F] font-bold text-[#1a1200] hover:bg-[#f5b94a] disabled:opacity-60 ${big ? "mt-4 px-6 py-3 text-base" : "px-5 py-2.5 text-sm"}`} data-testid="booth-vod-pick">
      <Upload className={big ? "h-5 w-5" : "h-4 w-4"} />{big ? "Choose your episode file" : "Send a different file"}
    </button>
  ));
  const ghost = "rounded-full border border-white/30 px-4 py-1.5 text-sm font-bold text-white hover:bg-white/10 disabled:opacity-60";
  const spin = <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-[#F0A71F]" />;
  const maxMin = Math.round(vod.maxSec / 60);
  const body = pct !== null ? row(spin, `Uploading your episode… ${Math.round(pct)}%`, "Keep this page open until it finishes.")
    : vod.state === "checking" ? row(spin, "Checking your episode", "We check the sound level and make the copy that airs. This takes a few minutes; you can close this page.")
    : vod.state === "ready" ? (
      <div>
        {row(<Check className="mt-0.5 h-5 w-5 shrink-0 text-[#4ade80]" />, "Ready to air", <>{vod.fileName} · {len(vod.durationSec)} · <span className="whitespace-nowrap">plays {dayName(info.startAtUtc)} {hm(info.onAirAtUtc)} ET</span></>, "ok")}
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => void listen()} className={ghost} data-testid="booth-vod-listen">{preview ? "Close the preview" : "Listen to it"}</button>
          {open && !signIn && <button type="button" disabled={busy} onClick={() => inp.current?.click()} className={ghost}>Send a different file</button>}
        </div>
        {signIn && pick()}
        {preview && <video src={preview} controls autoPlay playsInline className="mt-3 aspect-video w-full rounded-xl bg-black" data-testid="booth-vod-player" />}
      </div>
    )
    : vod.state === "refused" ? (
      <div>
        {row(<CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#fca5a5]" />, "This one can't air", vod.reason || "Try another file.", "no")}
        <div className={signIn ? "" : "mt-3 flex justify-center"}>{pick()}</div>
      </div>
    )
    : open ? (
      <div>
        <p className="mt-1 text-sm text-white/75">MP4, MOV, MP3 or WAV, up to {maxMin} minutes. Video, or audio on its own.</p>
        {pick(true)}
      </div>
    ) : row(<CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#fca5a5]" />, "No episode was sent", "Changes closed 30 minutes before your time, so the station plays your show's card in this slot.", "no");
  return (
    <div className="w-full max-w-md rounded-2xl bg-white/10 p-5 text-center" data-testid="booth-vod">
      <input ref={inp} type="file" accept="video/mp4,video/quicktime,audio/mpeg,audio/wav,audio/x-wav,audio/mp4,.mp4,.mov,.mp3,.wav,.m4a" className="hidden" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
      <p className="text-lg font-semibold">Send your recorded episode</p>
      {body}
      {err && <p className="mt-3 text-sm text-red-300" role="alert">{err}</p>}
      {open && pct === null && (
        <p className="mt-4 text-xs text-white/60">
          {vod.state === "ready" ? "You can change it until " : "Send it by "}<span className="whitespace-nowrap">{dayName(vod.changesCloseAtUtc)} {hm(vod.changesCloseAtUtc)} ET</span>.{" "}
          <button type="button" disabled={busy} onClick={() => void post("/format", { format: "live" })} className="font-semibold text-white/80 underline hover:text-white" data-testid="booth-vod-golive">Go live instead</button>
        </p>
      )}
    </div>
  );
}

/** Props that never change, so the page ticking its clock twice a second doesn't hand LiveKit a "new" setting each time. */
const CONNECT_OPTS = { autoSubscribe: false } as const;
const ROOM_STYLE = { height: "100dvh", display: "flex", flexDirection: "column", background: "#000741" } as const;
const CONTROLS = { microphone: true, camera: true, screenShare: false, chat: false, leave: true } as const;
const WATCH_CONTROLS = { microphone: false, camera: false, screenShare: false, chat: false, leave: true } as const;

/** An admin watching: joins on its own, with nothing to set up. */
function AutoWatch({ onJoin }: { onJoin: (c: LocalUserChoices) => void }) {
  useEffect(() => { onJoin({ username: "Admin watching", videoEnabled: false, audioEnabled: false, videoDeviceId: "", audioDeviceId: "" } as LocalUserChoices); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  return <p className="text-lg font-semibold">Joining as a watcher…</p>;
}

/**
 * Publishes the camera and mic the check-in already opened, once the room is connected, so the browser is asked only
 * once (PM, 10 Dec: Andrew's Chrome asked for the mic a second time in the room). If one has stopped, the room starts it
 * the usual way, and a failure there shows on the mic bar.
 */
function Handoff({ tracks, micId, camId }: { tracks: MediaStreamTrack[]; micId?: string; camId?: string }) {
  const room = useRoomContext();
  const done = useRef(false);
  useEffect(() => {
    if (!tracks.length || done.current) return;
    const lp = room.localParticipant;
    const go = async () => {
      if (done.current) return;
      done.current = true;
      for (const t of tracks) {
        const audio = t.kind === "audio";
        try {
          if (t.readyState !== "live") throw new Error("ended");
          const lt = audio ? new LocalAudioTrack(t, micConstraints(micId), false) : new LocalVideoTrack(t, camConstraints(camId), false);
          await lp.publishTrack(lt, { source: audio ? Track.Source.Microphone : Track.Source.Camera });
        } catch {
          t.stop();
          await (audio ? lp.setMicrophoneEnabled(true, micId ? { deviceId: micId } : undefined) : lp.setCameraEnabled(true, camId ? { deviceId: camId } : undefined)).catch(() => {});
        }
      }
    };
    if (room.state === ConnectionState.Connected) void go();
    else room.once(RoomEvent.Connected, go);
    return () => {
      room.off(RoomEvent.Connected, go);
      // Left before the room connected: let the camera and mic go.
      if (!done.current) tracks.forEach((t) => t.stop());
    };
  }, [room, tracks, micId, camId]);
  return null;
}

/**
 * Blur my background on air (PM, 5 Dec): the choice made on the check-in runs on the camera as it's sent, so the station,
 * the recording and the replay all get it. If this computer can't keep up, it comes off and the plain camera carries on.
 */
function RadioBlur() {
  const { cameraTrack } = useLocalParticipant();
  const [on, setOn] = useState(readBlur);
  useBlur(cameraTrack?.track instanceof LocalVideoTrack ? cameraTrack.track : null, on, () => { setOn(false); saveBlur(false); });
  return null;
}

export default function Booth({ id }: { id: string }) {
  const g = useMemo(() => new URLSearchParams(window.location.search).get("g") ?? "", []);
  const info = useQuery<Info>({ queryKey: ["/api/booth", id, g], queryFn: async () => (await apiRequest("GET", `/api/booth/${id}${g ? `?g=${encodeURIComponent(g)}` : ""}`)).json(), retry: false,
    // A recorded episode being checked on the VPS: look again every 10 seconds until it's ready or refused.
    refetchInterval: (q) => (q.state.data?.vod?.state === "checking" ? 10_000 : false) });
  const [conn, setConn] = useState<{ url: string; token: string } | null>(null);
  const [choices, setChoices] = useState<LocalUserChoices | null>(null);
  // The check-in's live camera and mic, handed over so the room doesn't ask the browser a second time (PM, 10 Dec).
  const [handed, setHanded] = useState<MediaStreamTrack[]>([]);
  const [error, setError] = useState("");
  const [left, setLeft] = useState(false);
  const [previewEnd, setPreviewEnd] = useState("");
  // A camera or mic the room couldn't start (PM, 10 Dec: Frank's show went out silent and nothing said so).
  const [deviceFail, setDeviceFail] = useState<DeviceFail | null>(null);
  const now = useNow();
  // An admin can preview any moment: ?at=2026-11-16T21:03:00Z plays the clock as if it were then.
  const previewShift = useMemo(() => { const at = Date.parse(new URLSearchParams(window.location.search).get("at") ?? ""); return Number.isFinite(at) ? at - Date.now() : 0; }, []);

  const watchParam = useMemo(() => new URLSearchParams(window.location.search).get("watch") === "1", []);
  const join = useCallback(async (c: LocalUserChoices, tracks: MediaStreamTrack[] = []) => {
    setError("");
    try {
      const r = await apiRequest("POST", `/api/booth/${id}/token`, { name: c.username, g: g || undefined, watch: watchParam || undefined });
      setChoices(c);
      setHanded(tracks);
      setConn(await r.json());
      return true;
    } catch (e) { setError(say(e)); return false; }
  }, [id, g, watchParam]);
  const onDisconnected = useCallback(() => setLeft(true), []);
  const onDeviceFailure = useCallback((f?: MediaDeviceFailure, kind?: MediaDeviceKind) => setDeviceFail({ kind, name: failName(f) }), []);
  // Starting the camera and mic fails here too, without saying which: the mic bar reads the room's own record of that.
  const onRoomError = useCallback((e: Error) => { if (isMediaError(e)) setDeviceFail((x) => x ?? { name: e.name, message: e.message }); else setError(say(e)); }, []);
  const onFixed = useCallback(() => setDeviceFail(null), []);
  const onJoin = useCallback((c: LocalUserChoices) => { void join(c); }, [join]);
  // A device the check-in handed over is published as it is; only one it didn't have is started by the room.
  const videoOpt = useMemo(() => (choices?.videoEnabled && !handed.some((t) => t.kind === "video") ? { deviceId: choices.videoDeviceId } : false), [choices, handed]);
  const audioOpt = useMemo(() => (choices?.audioEnabled && !handed.some((t) => t.kind === "audio") ? { deviceId: choices.audioDeviceId } : false), [choices, handed]);

  const shell = "flex min-h-screen flex-col items-center justify-center gap-5 bg-[#000741] p-4 text-white";
  if (info.isLoading) return <div className={shell} />;
  if (!info.data) {
    return (
      <div className={shell}>
        <p className="text-2xl font-bold">Your MilitaryVoices Radio show</p>
        <p className="max-w-md text-center text-white/75">{say(info.error)}</p>
        {!g && <a href="/host/dashboard" className="rounded-full bg-white px-5 py-2.5 font-semibold text-[#000741]">Sign in</a>}
      </div>
    );
  }
  const d = info.data;
  // A show ended early: the clock moves on to the outro now.
  const endedAt = d.endedAtUtc || previewEnd;
  const eff: Info = endedAt && Date.parse(endedAt) < Date.parse(d.offAirAtUtc) ? { ...d, offAirAtUtc: endedAt, endAtUtc: new Date(Math.min(Date.parse(d.endAtUtc), Date.parse(endedAt) + 45_000)).toISOString() } : d;
  const watching = watchParam && d.role === "admin";
  const endShow = async () => {
    setError("");
    // Previewing a moment (?at=): show what ending does on this screen only, without touching the real show.
    if (d.anytime && previewShift) { setPreviewEnd(new Date(Date.now() + previewShift).toISOString()); return; }
    try { await apiRequest("POST", `/api/booth/${id}/end`, { g: g || undefined }); await info.refetch(); } catch (e) { setError(say(e)); }
  };
  if (left) return <LeftShow info={eff} now={now + (d.anytime ? previewShift : 0)} onBack={() => { setLeft(false); setConn(null); setDeviceFail(null); setHanded([]); }} />;
  const header = (
    <div className="text-center">
      <p className="text-sm font-bold uppercase tracking-[0.14em] text-[#F0A71F]">MilitaryVoices Radio</p>
      <h1 className="mt-1 text-2xl font-bold [text-wrap:balance]">{d.show}</h1>
      <p className="mt-1 text-sm text-white/70">{d.day.replace(/^MilitaryVoices Radio · /, "")} · <span className="whitespace-nowrap">{hm(d.startAtUtc)}–{hm(d.endAtUtc)} ET</span> · <span className="whitespace-nowrap">{d.vod?.format === "recorded" ? "airs" : "live"} {hm(d.onAirAtUtc)}–{hm(d.offAirAtUtc)}</span></p>
    </div>
  );

  // A recorded episode: no camera or mic to check. The booth is where they send the file, any day ahead.
  if (!conn && !watchParam && d.vod?.format === "recorded" && (d.role === "host" || d.role === "admin")) {
    return (
      <div className={shell}>
        {header}
        <VodPanel id={id} g={g} info={d} onChange={() => void info.refetch()} />
      </div>
    );
  }

  if (!conn) {
    // An admin (or a developer's machine) can go in any time; the server agrees.
    const early = now < Date.parse(d.opensAtUtc) && !d.anytime;
    const canSwitch = !!d.vod && (d.role === "host" || d.role === "admin") && (now < Date.parse(d.vod.changesCloseAtUtc) || d.role === "admin");
    const toRecorded = async () => { setError(""); try { await apiRequest("POST", `/api/booth/${id}/format`, { g: g || undefined, format: "recorded" }); await info.refetch(); } catch (e) { setError(say(e)); } };
    return (
      <div data-lk-theme="default" className={shell}>
        {header}
        {early ? (
          <div className="rounded-2xl bg-white/10 p-5 text-center">
            <p className="text-lg font-semibold">Your Radio show opens at {hm(d.opensAtUtc)} ET</p>
            <p className="mt-1 text-sm text-white/70">An hour before your time. Come back then to check your camera and mic.</p>
            {d.role === "host" && <div className="mt-4"><p className="mb-2 text-xs text-white/60">Bringing a guest? Send them this link:</p><GuestLink link={d.guestLink} /></div>}
            {canSwitch && <p className="mt-4 text-xs text-white/60">Can't be there live? <button type="button" onClick={() => void toRecorded()} className="font-semibold text-white/80 underline hover:text-white" data-testid="booth-to-recorded">Send a recorded episode instead</button></p>}
          </div>
        ) : watchParam && d.role === "admin" ? (
          <AutoWatch onJoin={onJoin} />
        ) : (
          <RadioCheckIn username={d.role === "host" ? d.host : ""} onJoin={join} />
        )}
        {!watchParam && (d.role === "host" || d.role === "admin") && <RadioStreamIn id={id} />}
        {error && <p className="max-w-md text-center text-sm text-red-300">{error}</p>}
      </div>
    );
  }

  return (
    <LiveKitRoom
      data-lk-theme="default"
      serverUrl={conn.url}
      token={conn.token}
      connect
      connectOptions={CONNECT_OPTS}
      video={videoOpt}
      audio={audioOpt}
      onDisconnected={onDisconnected}
      onMediaDeviceFailure={onDeviceFailure}
      onError={onRoomError}
      style={ROOM_STYLE}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2 text-white">
        <p className="text-sm font-semibold">{d.show} <span className="font-normal text-white/60">· {watching ? "Watching only: this is what the host sees. You can't be seen or heard." : "you see and hear only your own show"}</span></p>
        <div className="flex flex-wrap items-center gap-3">{!watching && (d.role === "host" || d.role === "admin") && <ClipBar id={id} g={g} clip={d.clip} onChange={() => void info.refetch()} />}{d.role === "host" && <GuestLink link={d.guestLink} />}</div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row-reverse">
        <Rail info={eff} shift={d.anytime ? previewShift : 0} onEnd={!watching && (d.role === "host" || d.role === "admin") ? endShow : undefined} error={error} />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {!watching && <Handoff tracks={handed} micId={choices?.audioDeviceId || undefined} camId={choices?.videoDeviceId || undefined} />}
          {!watching && <MicGuard info={eff} shift={d.anytime ? previewShift : 0} fail={deviceFail} onFixed={onFixed} micId={choices?.audioDeviceId || undefined} camWanted={!!choices?.videoEnabled} />}
          {!watching && <OnAirNotice info={eff} shift={d.anytime ? previewShift : 0} />}
          <div className="min-h-0 flex-1"><BookingStage signupId={d.signupId} info={eff} shift={d.anytime ? previewShift : 0} watching={watching} /></div>
        </div>
      </div>
      {!watching && <RadioBlur />}
      <ControlBar controls={watching ? WATCH_CONTROLS : CONTROLS} />
    </LiveKitRoom>
  );
}
