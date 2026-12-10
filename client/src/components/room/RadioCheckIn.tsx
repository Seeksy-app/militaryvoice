// The Radio's check-in (Andrew, 5 Dec: "add for the radio studio, the scanning of the podcaster's background, framing,...
// Make suggestions. Just like we do in the their studio"; "Build it with extras"). The Studio's camera check on the Radio's
// navy: the 3-second scan, one plain tip or "You look great", the framing guide and Blur my background, plus the mic level
// and plain words when a camera or mic won't start. All of it works in the browser and sends nothing, and none of it ever
// stops anyone going on air. It replaces LiveKit's PreJoin, so it hands back the same choices.
import { memo, useEffect, useRef, useState } from "react";
import { LocalVideoTrack } from "livekit-client";
import type { LocalUserChoices } from "@livekit/components-react";
import { Check, ChevronDown, Loader2, Mic, MicOff, Play, Radio, RotateCw, Video, VideoOff } from "lucide-react";
import { TIP_TEXT, useLookCheck, type LookTip } from "@/components/room/lookCheck";
import { blurNote, readBlur, saveBlur, useBlur } from "@/components/room/blur";
import { FRAMING_TIPS, FramingGuide, MicStatus, ScanSweep, mediaProblem } from "@/components/room/CheckIn";
import { useHideHelpOnPhone } from "@/lib/helpPlacement";
import { BlockedHelp, blockedKinds, type Blocked } from "@/components/room/blocked";

/** The camera as the station sends it (LiveKit's 720p), asked for once here so the room can use the same camera and mic. */
export const camConstraints = (id?: string): MediaTrackConstraints => ({ ...(id ? { deviceId: { exact: id } } : {}), width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } });
export const micConstraints = (id?: string): MediaTrackConstraints => (id ? { deviceId: { exact: id } } : {});

/** A mic or camera button: the left part turns it on or off, the arrow picks which one (a plain list underneath). */
function DeviceButton({ on, onToggle, kind, devices, value, onPick }: { on: boolean; onToggle: () => void; kind: "mic" | "cam"; devices: MediaDeviceInfo[]; value?: string; onPick: (id?: string) => void }) {
  const mic = kind === "mic";
  const name = mic ? "Microphone" : "Camera";
  const Icon = mic ? (on ? Mic : MicOff) : (on ? Video : VideoOff);
  return (
    <div className={`flex h-10 items-stretch overflow-hidden rounded-lg ${on ? "bg-white/10" : "bg-[#d92d20]"}`}>
      <button type="button" onClick={onToggle} aria-pressed={on} aria-label={`${name} ${on ? "on" : "off"}`} title={on ? `Turn ${name.toLowerCase()} off` : `Turn ${name.toLowerCase()} on`} className="flex items-center gap-2 px-3 text-[14px] font-semibold hover:bg-white/10" data-testid={`radio-${kind}`}>
        <Icon className="h-5 w-5" aria-hidden /><span className="hidden sm:inline">{name}</span>
      </button>
      {devices.length > 0 && (
        <label className="relative flex items-center border-l border-white/15 px-2 hover:bg-white/10">
          <ChevronDown className="h-4 w-4" aria-hidden />
          <select aria-label={`Pick a ${name.toLowerCase()}`} value={value ?? ""} onChange={(e) => onPick(e.target.value || undefined)} className="absolute inset-0 cursor-pointer opacity-0">
            <option value="">{mic ? "Mic: default" : "Camera: default"}</option>
            {devices.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || name}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

/** Quieter than this all through the test (RMS of the samples) means we heard nothing: a dead or wrong mic. */
const SILENT = 0.008;
const TEST_SECONDS = 5;

/**
 * Test your audio (Andrew, 10 Dec: "we should add 'test your audio' before entering"): five seconds from the picked mic,
 * played straight back so they hear what listeners will hear. Uses the check-in's own mic, so no new prompt. Nothing is
 * uploaded or kept, and it's a nudge: Enter Radio works without it.
 */
function AudioTest({ track }: { track: MediaStreamTrack }) {
  const [state, setState] = useState<"idle" | "recording" | "playing" | "heard" | "quiet" | "good">("idle");
  const [left, setLeft] = useState(TEST_SECONDS);
  const stopAll = useRef<() => void>(() => {});
  useEffect(() => () => stopAll.current(), []);
  const run = () => {
    stopAll.current();
    if (typeof MediaRecorder === "undefined") return;
    const stream = new MediaStream([track]);
    let rec: MediaRecorder;
    try { rec = new MediaRecorder(stream); } catch { return; }
    const ctx = new AudioContext();
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(an.fftSize);
    let peak = 0, url = "";
    const audio = new Audio();
    const chunks: Blob[] = [];
    const meter = window.setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      peak = Math.max(peak, Math.sqrt(sum / buf.length));
    }, 100);
    const tick = window.setInterval(() => setLeft((n) => Math.max(1, n - 1)), 1000);
    const end = window.setTimeout(() => { if (rec.state === "recording") rec.stop(); }, TEST_SECONDS * 1000);
    stopAll.current = () => {
      window.clearInterval(meter); window.clearInterval(tick); window.clearTimeout(end);
      if (rec.state === "recording") { rec.ondataavailable = null; rec.onstop = null; rec.stop(); }
      audio.pause(); audio.onended = null;
      if (url) URL.revokeObjectURL(url);
      void ctx.close().catch(() => {});
    };
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      window.clearInterval(meter); window.clearInterval(tick);
      void ctx.close().catch(() => {});
      if (peak < SILENT || !chunks.length) { setState("quiet"); return; }
      url = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType || "audio/webm" }));
      audio.src = url;
      audio.onended = () => { URL.revokeObjectURL(url); url = ""; setState("heard"); };
      setState("playing");
      void audio.play().catch(() => { URL.revokeObjectURL(url); url = ""; setState("heard"); });
    };
    setLeft(TEST_SECONDS);
    setState("recording");
    rec.start();
  };
  const btn = "inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-[15px] font-bold";
  return (
    <div className="mt-4 rounded-xl border-2 border-[#F0A71F] bg-[#F0A71F]/10 p-3" data-testid="audio-test" data-state={state}>
      {state === "idle" && <>
        <button type="button" onClick={run} className={`${btn} w-full bg-[#F0A71F] text-[#000741] hover:brightness-105`} data-testid="audio-test-start"><Mic className="h-5 w-5" aria-hidden />Test your audio</button>
        <p className="mt-2 text-center text-[13px] text-white/70">Record 5 seconds and hear what listeners will hear.</p>
      </>}
      {state === "recording" && (
        <p className="flex h-11 items-center justify-center gap-3 text-[16px] font-bold" aria-live="polite">
          <span className="h-3 w-3 animate-pulse rounded-full bg-[#ED1C24]" aria-hidden />Say a few words… <span className="tabular-nums">{left}</span>
        </p>
      )}
      {state === "playing" && <p className="flex h-11 items-center justify-center gap-2 text-[16px] font-bold" aria-live="polite"><Play className="h-5 w-5" aria-hidden />Playing it back. This is what listeners hear.</p>}
      {state === "heard" && <>
        <p className="text-center text-[15px] font-semibold">How did that sound?</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setState("good")} className={`${btn} bg-white text-[#000741] hover:bg-white/90`} data-testid="audio-test-good"><Check className="h-5 w-5" aria-hidden />Sounds good</button>
          <button type="button" onClick={run} className={`${btn} border border-white/30 text-white hover:bg-white/10`} data-testid="audio-test-again"><RotateCw className="h-4 w-4" aria-hidden />Try again</button>
        </div>
      </>}
      {state === "quiet" && <>
        <p className="text-[15px] font-semibold [text-wrap:pretty]" role="alert">We couldn't hear anything in that test. Pick your mic with the arrow next to the mic button above, then try again.</p>
        <button type="button" onClick={run} className={`${btn} mt-2 w-full bg-white text-[#000741] hover:bg-white/90`} data-testid="audio-test-again"><RotateCw className="h-4 w-4" aria-hidden />Try again</button>
      </>}
      {state === "good" && (
        <p className="flex items-center justify-between gap-3 text-[15px] font-semibold" data-testid="audio-test-done">
          <span className="flex items-center gap-2"><span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-[#12b76a]" aria-hidden><Check className="h-3.5 w-3.5" /></span>Your audio sounds good.</span>
          <button type="button" onClick={run} className="text-[13px] font-semibold text-white/75 underline underline-offset-2 hover:text-white">Test again</button>
        </p>
      )}
    </div>
  );
}

/**
 * `onJoin` resolves false when going in didn't work (the page says why); the camera and mic come back on for another go.
 * It gets the live camera and mic too, so the room uses them without asking the browser a second time (PM, 10 Dec).
 * Memoised: the booth page re-renders twice a second for its clock.
 */
export const RadioCheckIn = memo(function RadioCheckIn({ username, onJoin }: { username: string; onJoin: (c: LocalUserChoices, tracks: MediaStreamTrack[]) => Promise<boolean> }) {
  const [name, setName] = useState(username);
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [micId, setMicId] = useState<string>();
  const [camId, setCamId] = useState<string>();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState(false);
  const [problem, setProblem] = useState("");
  // Whether the mic really started here (PM, 10 Dec: "Enter Radio" let a dead mic through and the show went out silent).
  const [micOk, setMicOk] = useState(false);
  const [tried, setTried] = useState(false);
  // The browser (or the computer) is blocking the camera, the mic or both: say exactly how to unblock it.
  const [blocked, setBlocked] = useState<Blocked | null>(null);
  // The live mic, for Test your audio.
  const [micTrack, setMicTrack] = useState<MediaStreamTrack | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  // The preview's camera as a LiveKit track, so the same blur as on air runs on it.
  const [preview, setPreview] = useState<LocalVideoTrack | null>(null);
  const [blur, setBlurState] = useState(readBlur);
  const setBlur = (on: boolean) => { setBlurState(on); saveBlur(on); };
  const blurState = useBlur(preview, blur, () => setBlur(false));
  // On a phone the Ask Alex bubble would sit on Enter Radio (PM, 5 Dec), so it stays off at phone width here.
  useHideHelpOnPhone();
  useEffect(() => { if (username && !name) setName(username); }, [username]); // eslint-disable-line react-hooks/exhaustive-deps

  // The preview: their camera and mic, with a live level so they can see the mic works.
  useEffect(() => {
    let stop = false, raf = 0;
    let ctx: AudioContext | null = null;
    let cam0: LocalVideoTrack | null = null;
    setLevel(0); setMicOk(false); setTried(false); setBlocked(null);
    if (!mic && !cam) { stream.current = null; return; }
    // One ask for both, so the browser shows one prompt. If it blocks one of them, the other still starts.
    const want = { video: cam ? camConstraints(camId) : false, audio: mic ? micConstraints(micId) : false } as const;
    const open = async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error("No camera or mic here"), { name: "NotFoundError" });
      try { return await navigator.mediaDevices.getUserMedia(want); } catch (e) {
        if ((e as Error).name !== "NotAllowedError") throw e;
        const b = await blockedKinds(mic, cam, e as Error);
        if (!stop) setBlocked(b);
        const rest = { video: b.cam ? false : want.video, audio: b.mic ? false : want.audio };
        if (b.system || (!rest.video && !rest.audio)) throw e;
        return await navigator.mediaDevices.getUserMedia(rest);
      }
    };
    open()
      .then(async (s) => {
        if (stop) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        setProblem("");
        setMicOk(s.getAudioTracks().some((t) => t.readyState === "live"));
        setMicTrack(s.getAudioTracks().find((t) => t.readyState === "live") ?? null);
        setTried(true);
        const vt = s.getVideoTracks()[0];
        if (vt) {
          cam0 = new LocalVideoTrack(vt, undefined, true);
          if (video.current) cam0.attach(video.current);
          setPreview(cam0);
        }
        setDevices(await navigator.mediaDevices.enumerateDevices());
        if (mic && s.getAudioTracks().length) {
          ctx = new AudioContext();
          const an = ctx.createAnalyser();
          an.fftSize = 512;
          ctx.createMediaStreamSource(s).connect(an);
          const buf = new Uint8Array(an.fftSize);
          const tick = () => {
            an.getByteTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i++) sum += ((buf[i] - 128) / 128) ** 2;
            const l = Math.min(1, Math.sqrt(sum / buf.length) * 4);
            setLevel(l);
            if (l > 0.12) setHeard(true);
            raf = requestAnimationFrame(tick);
          };
          tick();
        }
      })
      .catch((e: Error) => { if (!stop) { if (e.name !== "NotAllowedError") setProblem(mediaProblem(e)); setTried(true); } });
    return () => {
      stop = true; cancelAnimationFrame(raf); void ctx?.close(); setMicTrack(null);
      const t = cam0;
      setPreview(null);
      if (t) void t.stopProcessor().catch(() => {}).finally(() => t.detach());
      stream.current?.getTracks().forEach((x) => x.stop()); stream.current = null;
    };
  }, [mic, cam, micId, camId, again]);

  const cams = devices.filter((d) => d.kind === "videoinput" && d.deviceId);
  const mics = devices.filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "communications");
  const enter = async () => {
    if (!name.trim()) { setError("Your name, please."); return; }
    setBusy(true); setError("");
    // Hand the camera and mic over to the show: copies that keep running, so the room never asks the browser again.
    const live = stream.current?.getTracks().filter((t) => t.readyState === "live") ?? [];
    const handed = live.map((t) => t.clone());
    live.forEach((t) => t.stop());
    const ok = await onJoin({ username: name.trim(), videoEnabled: cam, audioEnabled: mic, videoDeviceId: camId ?? "", audioDeviceId: micId ?? "" }, handed);
    if (!ok) { handed.forEach((t) => t.stop()); setBusy(false); setAgain((n) => n + 1); }
  };

  // Look your best: a 3-second scan, then one honest tip. It scans again for a new camera.
  const camShown = cam && !problem && !blocked?.cam;
  const look = useLookCheck(video, camShown && !!preview, camId ?? "");
  const scanning = look.status === "scanning";
  const framed = look.status === "ok" && !FRAMING_TIPS.includes(look.tip as LookTip);
  const note = blurNote(blurState);
  // No working mic (off, or it didn't start): going in is still allowed, but the button says what it means.
  const noMic = !mic || (tried && !micOk);

  return (
    <div className="w-full max-w-xl" data-testid="booth-prejoin">
      <div className="relative aspect-video overflow-hidden rounded-xl bg-[#0b1f4a]">
        <video ref={video} autoPlay muted playsInline className={`h-full w-full -scale-x-100 object-cover ${camShown ? "" : "invisible"}`} />
        {camShown && !scanning && <FramingGuide framed={framed} />}
        {camShown && scanning && <ScanSweep />}
        {!camShown && <div className="absolute inset-0 flex items-center justify-center text-white/60"><VideoOff className="h-12 w-12" aria-hidden /></div>}
      </div>
      <div className="mt-3 flex items-center gap-3 px-1">
        <Mic className="h-5 w-5 shrink-0 text-white/75" aria-hidden />
        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-white/15" aria-hidden>
          <div className="h-full rounded-full bg-[#12b76a] transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
        </div>
        <MicStatus mic={mic} problem={problem || (blocked?.mic ? "blocked" : "")} heard={heard} dark />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <DeviceButton kind="mic" on={mic} onToggle={() => setMic(!mic)} devices={mics} value={micId} onPick={setMicId} />
        <DeviceButton kind="cam" on={cam} onToggle={() => setCam(!cam)} devices={cams} value={camId} onPick={setCamId} />
        {camShown && (
          <label className="flex h-10 w-full cursor-pointer select-none items-center justify-between gap-2.5 rounded-lg bg-white/10 px-3 text-[13px] font-semibold sm:ml-auto sm:w-auto" data-testid="blur-switch">
            <span className="flex items-center gap-2">{blurState === "starting" && blur ? <Loader2 className="h-3.5 w-3.5 animate-spin text-white/70" aria-hidden /> : null}Blur my background</span>
            <button type="button" role="switch" aria-checked={blur} aria-label="Blur my background" onClick={() => setBlur(!blur)} className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${blur ? "bg-[#F0A71F]" : "bg-white/30"}`}>
              <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-all ${blur ? "left-[18px]" : "left-0.5"}`} />
            </button>
          </label>
        )}
      </div>
      {note && <p className="mt-2 px-1 text-[13px] text-white/65" data-testid="blur-note">{note}</p>}
      {problem && <p className="mt-3 px-1 text-sm font-semibold text-[#fda29b]" data-testid="radio-device-problem">{problem}</p>}
      {blocked && (
        <div className="mt-3 rounded-lg border-2 border-[#ED1C24] bg-[#ED1C24]/15 px-3 py-3 text-sm font-semibold text-white" role="alert" data-testid="radio-blocked">
          <BlockedHelp blocked={blocked} />
          <button type="button" onClick={() => setAgain((n) => n + 1)} className="mt-3 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-white text-sm font-extrabold text-[#000741] hover:bg-white/90 sm:w-auto sm:px-5" data-testid="radio-blocked-retry"><RotateCw className="h-4 w-4" aria-hidden />Try again</button>
        </div>
      )}
      {look.status === "ok" && (look.tip ? (
        <p className="mt-3.5 flex items-start gap-2.5 text-[15px] font-semibold [text-wrap:balance]" data-testid="look-tip" data-tip={look.tip}>
          <span className="mt-px flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-[#F79009] text-[13px] font-bold text-white" aria-hidden>!</span>{TIP_TEXT[look.tip]}
        </p>
      ) : (
        <p className="mt-3.5 flex items-center gap-2.5 text-[15px] font-semibold" data-testid="look-great">
          <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-[#12b76a]" aria-hidden><Check className="h-3.5 w-3.5" /></span>You look great. Good light, good framing.
        </p>
      ))}
      {mic && micTrack && <AudioTest key={micTrack.id} track={micTrack} />}
      <div className="mt-4">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Your name" placeholder="Your name" className="h-11 w-full rounded-lg border border-white/15 bg-white/5 px-3 text-[15px] text-white outline-none placeholder:text-white/45 focus:border-white/40" data-testid="radio-name" />
        <button type="button" onClick={() => void enter()} disabled={busy} className={`mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-lg text-[16px] font-bold disabled:opacity-70 ${noMic ? "border-2 border-[#F0A71F] bg-transparent text-white hover:bg-white/10" : "bg-white text-[#000741] hover:bg-white/90"}`} data-testid="radio-enter" data-nomic={noMic ? "1" : "0"}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : noMic ? <MicOff className="h-5 w-5" aria-hidden /> : <Radio className="h-5 w-5" aria-hidden />} {noMic ? "Go in without a mic?" : "Enter Radio"}
        </button>
        {noMic && <p className="mt-2 text-center text-[13px] text-white/70" data-testid="radio-nomic-note">Listeners won't hear you until your mic works.</p>}
        {look.status === "ok" && look.tip && <p className="mt-2 text-center text-[13px] text-white/60">The tip is only a suggestion. You can go on any time.</p>}
        {error && <p className="mt-3 text-center text-sm font-semibold text-[#fda29b]">{error}</p>}
      </div>
    </div>
  );
});
