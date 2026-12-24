// Separate tracks per person (Andrew, 22 Dec 2026: "Pro only"). The plain rules both the server and the Library use:
// who in a studio room gets a track, which file each stretch belongs to, and what the files are called.
// The server side is server/recordingTracks.ts; the worker that lines the parts up is agent/tracksAlign.ts.

/** A person in a My Studio room (my-<studioId>) who gets a track of their own: the owner, a guest, or an extra camera. */
export function isTrackPerson(identity: string, studioId: number): boolean {
  if (/^guest-[a-z0-9]+$/i.test(identity)) return true;
  return new RegExp(`^owner-${studioId}-(cam-)?[a-f0-9]+$`).test(identity);
}

/** An extra camera (owner-<id>-cam-<hex>): picture only, so it gets a video file and no WAV. */
export const isExtraCamera = (identity: string) => /^owner-\d+-cam-[a-f0-9]+$/.test(identity);

/**
 * The microphone tracks someone has published right now (LiveKit track ids), muted or not. With cameras off (Andrew,
 * 22 Dec: "Audio + video opt-in") each of these is recorded on its own. Screen sound and clips aren't mics.
 */
export function micTracksOf(p: { tracks?: { sid?: string; type?: unknown; source?: unknown }[] }): string[] {
  // LiveKit's numbers: type AUDIO 0, source MICROPHONE 2. The SDK gives numbers, a webhook's JSON may give names.
  const audio = (t: unknown) => t === undefined || t === 0 || t === "AUDIO";
  const mic = (s: unknown) => s === 2 || s === "MICROPHONE";
  return (p.tracks ?? []).filter((t) => audio(t.type) && mic(t.source) && /^TR_\w+$/.test(t.sid ?? "")).map((t) => t.sid!);
}

/** The mic track a part's raw file came from: its id is the end of the file name (…-TR_abc123.ogg). "" for the others. */
export const trackSidOf = (path: string): string => /-(TR_\w+)\.\w+$/.exec(path)?.[1] ?? "";

const squash = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Which file a stretch belongs to. Identities are new on every join (guest-<random>, owner-<id>-<random>), so a person
 * who leaves and comes back is matched by who they are: the owner is always "owner", a guest by the name they typed,
 * an extra camera by its name. Two guests who type the same name share a file; that's rare, and their parts still
 * line up (each part sits at its own time).
 */
export function personKey(identity: string, name: string, studioId: number): string {
  if (isExtraCamera(identity)) return `cam:${squash(name) || identity}`;
  if (new RegExp(`^owner-${studioId}-[a-f0-9]+$`).test(identity)) return "owner";
  return `guest:${squash(name) || identity}`;
}

/** LiveKit's nanosecond times (bigint, or its text) as milliseconds; 0 when missing. */
export function nsToMs(ns: unknown): number {
  if (ns === null || ns === undefined || ns === "") return 0;
  try {
    const n = typeof ns === "bigint" ? ns : BigInt(String(ns));
    return n > BigInt(0) ? Number(n / BigInt(1000)) / 1000 : 0;
  } catch {
    return 0;
  }
}

/** A file name a download keeps: "<Recording title> - <Name>.<ext>", with nothing a filesystem refuses. */
export function trackFileName(title: string, name: string, ext: "mp4" | "wav" | "zip"): string {
  const clean = (s: string) => s.normalize("NFKC").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
  const base = [clean(title).slice(0, 80), clean(name).slice(0, 60)].filter(Boolean).join(" - ") || "Track";
  return `${base}.${ext}`;
}

/** What the Studio reads: on = this account gets separate tracks; video = each person's camera is recorded too (the host's box). */
export type StudioTracks = { on: boolean; video: boolean };
export const TRACKS_HOST_ONLY = "The host chooses this.";
export const TRACKS_WHILE_RECORDING = "It changes for your next recording.";

/**
 * What the host's Library gets for one recording. Sound only: videoUrl is null for everyone. An extra camera: audioUrl
 * is null. Someone whose mic never sent any sound has no file and isn't listed.
 */
export type RecordingTracks = {
  status: "recording" | "processing" | "ready" | "failed";
  people: { person: string; name: string; videoUrl: string | null; audioUrl: string | null; durationSec: number }[];
  /** All the WAVs in one zip (the videos are too big to zip together: a single upload stops at 5 GB). */
  zipUrl: string | null;
};

/** The setting that switches tracks on: "off" (nobody), "pro" (Pro plans and the owner/admin accounts). Per account: tracks:<email> = on | off. */
export const TRACKS_MODES = ["off", "pro"] as const;
export type TracksMode = (typeof TRACKS_MODES)[number];
