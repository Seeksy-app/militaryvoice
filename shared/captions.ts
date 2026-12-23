// Live captions (Andrew, 30 Nov 2026: "Yes, build it", on Deepgram nova-3 from the Alex VPS).
// The shapes the server, the captions worker (agent/liveCaptions.ts) and the client share, and the .srt/.vtt writers.

/** A studio's caption settings (GET/PATCH /api/host/my-studio/captions, and `captions` on GET /api/host/my-studio). */
export interface CaptionSettings {
  /**
   * Captions run in this studio at all (PM, 23 Dec: each minute is a Deepgram cost, so the host turns them on). Off by
   * default. The host's switch only, and it can't change while the studio records or is live.
   */
  on: boolean;
  /** Show captions on the watch page (when on). On by default. */
  watch: boolean;
  /** Put captions in the stream (burned into the composite, when on). Off by default; takes effect on the next broadcast. */
  burn: boolean;
}
export const DEFAULT_CAPTION_SETTINGS: CaptionSettings = { on: false, watch: true, burn: false };

/** One message on the room's "captions" data topic. Interim lines from one speaker replace each other until final. */
export interface CaptionMessage {
  type: "caption";
  speaker: string;
  text: string;
  final: boolean;
  role: "host" | "guest";
}
export const CAPTIONS_TOPIC = "captions";

/** A finished line, timed from the start of the recording. */
export interface TimedCaption {
  startMs: number;
  endMs: number;
  speaker: string;
  text: string;
}
/** GET /api/host/recordings/:id/captions. A recording with no captions is a 404. */
export interface RecordingCaptions {
  srtUrl: string;
  vttUrl: string;
  speakers: string[];
  lines: TimedCaption[];
}

/** Words Deepgram should expect on a military show, sent as keyterms with the show title and the names in the room. */
export const MILITARY_KEYTERMS = [
  "MOS", "pogue", "MEF", "FSSG", "MCRD", "MCT", "SOI", "PCS", "TDY", "DD-214", "VA", "TSP", "GI Bill", "BAH", "PT",
  "NCO", "SNCO", "CO", "XO", "OCS", "ROTC", "Oorah", "Hooah", "Hooyah", "Semper Fi", "Lejeune", "Pendleton", "Twentynine Palms",
  "Fort Liberty", "Fort Bragg", "Fort Hood", "Fort Cavazos", "Fort Campbell", "Okinawa", "Fallujah", "Ramadi", "Kandahar", "Helmand",
  "Bagram", "Humvee", "MRAP", "corpsman", "Marine", "Airman", "Guardian", "Coast Guard", "National Guard", "Reservist",
  "deployment", "PTSD", "TBI", "MilitaryVoices",
];

const pad = (n: number, w = 2) => String(Math.floor(n)).padStart(w, "0");
const stamp = (ms: number, sep: "," | ".") => {
  const t = Math.max(0, Math.round(ms));
  return `${pad(t / 3_600_000)}:${pad((t / 60_000) % 60)}:${pad((t / 1000) % 60)}${sep}${pad(t % 1000, 3)}`;
};
/** Never two cues on top of each other, never a zero-length one. */
const tidy = (lines: TimedCaption[]) => {
  const sorted = [...lines].filter((l) => l.text.trim()).sort((a, b) => a.startMs - b.startMs);
  return sorted.map((l, i) => {
    const next = sorted[i + 1]?.startMs ?? Infinity;
    const end = Math.min(Math.max(l.endMs, l.startMs + 800), next);
    return { ...l, endMs: Math.max(end, l.startMs + 1) };
  });
};
const said = (l: TimedCaption) => (l.speaker ? `${l.speaker}: ${l.text}` : l.text).replace(/\s+/g, " ").trim();

export function toSrt(lines: TimedCaption[]): string {
  return tidy(lines).map((l, i) => `${i + 1}\n${stamp(l.startMs, ",")} --> ${stamp(l.endMs, ",")}\n${said(l)}\n`).join("\n");
}
export function toVtt(lines: TimedCaption[]): string {
  const cue = (l: TimedCaption) => `${stamp(l.startMs, ".")} --> ${stamp(l.endMs, ".")}\n${l.speaker ? `<v ${l.speaker.replace(/[<>]/g, "")}>` : ""}${l.text.replace(/\s+/g, " ").trim().replace(/</g, "&lt;")}\n`;
  return `WEBVTT\n\n${tidy(lines).map(cue).join("\n")}`;
}
