// Which file a clip is cut from. A recording of two minutes or less becomes one clip of its cleaned copy (agent/clipper.ts), but
// the clip never said so, so a remake cut the original by the cleaned copy's seconds: the ums came back and the end was lost
// (Andrew, 23 Dec 2026). Its source stays as stored, because "Post associated clips" leaves out clips marked "clean".
import type { CleanResult } from "./schema.js";

/** What the worker writes as the reason for that one clip. Keep in step with agent/clipper.ts. */
export const WHOLE_CLEANED = "the whole video, cleaned";

type Clip = { source: string; reason: string; startSec: number; endSec: number };

/** Are this clip's seconds in the cleaned copy? `clean`: the recording's clean state, as stored. */
export function cutFromClean(clip: Clip, clean: string | null | undefined): boolean {
  if (clip.source === "clean") return true;
  if (clip.reason !== WHOLE_CLEANED) return false;
  let c: Partial<CleanResult> | null = null;
  try { c = clean ? (JSON.parse(clean) as Partial<CleanResult>) : null; } catch { c = null; }
  // Nothing to take out, or the cleaning failed: no cleaned video, and the clip was cut from the original.
  if (c?.status !== "done" || !c.videoKey) return false;
  // Cleaned only after the clip was made: the whole clip is still as long as the original.
  const was = c.durationSec ?? 0, now = was - (c.removedSec ?? 0);
  return !(clip.startSec === 0 && was > now && Math.abs(clip.endSec - was) < Math.abs(clip.endSec - now));
}
