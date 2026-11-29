// Run of show v2, Packet B3 (29 Nov 2026): every file a creator adds to a show (an intro video, a sponsor spot, a clip
// to play) is checked by the clip worker before it can go on air. It must play from start to end; anything over 1080p,
// HDR or 10-bit, or in a codec a browser can't be counted on to play, gets a playable copy made (fixed). Loudness is
// measured so the console can level it against the room.
//
// server/mediaCheck.ts queues and records the checks; agent/clipper.ts (handleMediaCheck) does the work.

export type MediaCheckStatus = "queued" | "running" | "ok" | "refused" | "failed";

export interface MediaCheck {
  id: number;
  status: MediaCheckStatus;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  fps: number | null;
  /** Integrated loudness (EBU R128), LUFS. */
  lufs: number | null;
  truePeakDb: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
  /** A playable copy we made; use fixed.key (recordings bucket) in place of the upload when it's set. */
  fixed: { key: string; width: number | null; height: number | null; sizeBytes: number } | null;
  /** A plain-word line when refused or failed. */
  reason: string | null;
  checkedAt: string | null;
  /** Once ok: a permanent link that plays the right file (the fixed copy, else the original). It never expires, so
   *  it's the one to store on a part or a console row; each visit redirects to a fresh signed link. null until ok. */
  playUrl: string | null;
}

/** What the worker reports when it's done (POST /api/agent/media-checks/:id/done). */
export interface MediaCheckReport {
  ok: boolean;
  durationSec?: number | null;
  width?: number | null;
  height?: number | null;
  videoCodec?: string | null;
  audioCodec?: string | null;
  fps?: number | null;
  lufs?: number | null;
  truePeakDb?: number | null;
  hasVideo?: boolean;
  hasAudio?: boolean;
  fixed?: { key: string; width: number | null; height: number | null; sizeBytes: number } | null;
  reason?: string | null;
}

/** The lines a creator sees when a file is refused. */
export const MEDIA_REFUSED = {
  unreadable: "This file won't play: it has no video or sound we can read.",
  partway: "It stops playing partway through.",
  tooShort: "It's too short to play: under half a second.",
  tooLong: "It's over 3 hours long. Trim it and add it again.",
  failed: "We couldn't check this file. Add it again, or try another copy.",
} as const;

/** Over this, the file is refused rather than re-encoded (a whole recorded show belongs in Library, not a run of show). */
export const MEDIA_MAX_SEC = 3 * 3600;
