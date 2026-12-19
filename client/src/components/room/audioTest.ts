// Test your sound: five seconds from the picked mic, played straight back, shared by the Radio check-in and the Studio's
// set-up screen (Riccoh's Studio feedback, Andrew 19 Dec: "go with proposed"). Nothing is uploaded or kept.
import { useEffect, useRef, useState } from "react";

/** Quieter than this all through the test (RMS of the samples) means we heard nothing: a dead or wrong mic. */
export const SILENT = 0.008;
export const TEST_SECONDS = 5;

/** Five seconds from `track`, then played back: "quiet" when nothing was heard, "heard" once it has played. */
export function useAudioTest(track: MediaStreamTrack) {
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
  return { state, setState, left, run };
}
