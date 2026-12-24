// The names a podcaster corrected, for a clip that's made again (Andrew's yes, 24 Dec 2026). The clip maker listens to the clip
// afresh each time, and can hear a corrected name in a way nobody has listed. Here it's told how the saved words have it: only
// when a corrected name is really said in this clip.
// And the words themselves, as the clip maker first heard them, so a clip that's made again says the same (Andrew's yes, 24 Dec 2026).
// Kept in clip_framing as "words", with the file they're the seconds of: another file (a cleaned copy made since), and they aren't used.
import type { Express, RequestHandler } from "express";
import { sql } from "drizzle-orm";
import { db } from "./storage.js";
import { put, read, rowsOf } from "./clipFraming.js";
import { savedOf } from "../agent/savedWords.js";
import { clipAt } from "../shared/clipSeconds.js";
import { storage } from "./storage.js";
import { fixesForRecording } from "./spellings.js";
import { swapAll } from "../shared/spellings.js";
import { cutFromClean } from "../shared/clipSource.js";
import type { ClipRow, RecordingRow } from "../shared/schema.js";

type Line = [number, number, string, string];
const NOT_WORD = new RegExp("[^\\p{L}\\p{N}]+", "gu");
const plain = (s: string) => s.toLowerCase().replace(NOT_WORD, " ").trim();

/** What was said in the clip, as saved, with every correction made; null when no corrected name is in it. */
export function savedWords(clip: Pick<ClipRow, "startSec" | "endSec" | "source" | "reason" | "transcript">, rec: Pick<RecordingRow, "transcriptJson" | "clean">, fixes: { to: string; from: string[] }[]): { said: string; names: string[] } | null {
  if (!fixes.length) return null;
  let lines: Line[] = [];
  try { const v = JSON.parse(rec.transcriptJson || "[]"); if (Array.isArray(v)) lines = v; } catch { /* none kept */ }
  // Cut from the cleaned copy: its seconds aren't the transcript's, so only the clip's own words will do.
  const near = cutFromClean(clip, rec.clean) ? [] : lines.filter((l) => Number(l?.[1]) > clip.startSec - 1 && Number(l?.[0]) < clip.endSec + 1).map((l) => String(l[3] ?? ""));
  const said = swapAll((near.length ? near.join(" ") : clip.transcript).slice(0, 12_000), fixes).text, has = ` ${plain(said)} `;
  const names = Array.from(new Set(fixes.map((f) => f.to))).filter((n) => plain(n) && has.includes(` ${plain(n)} `));
  return names.length ? { said, names } : null;
}

/** The file this clip's seconds are in. */
function fileOf(clip: ClipRow, rec: RecordingRow): string {
  let clean: { videoKey?: string } | null = null;
  try { clean = JSON.parse(rec.clean || "null"); } catch { /* none */ }
  return (clean?.videoKey && cutFromClean(clip, rec.clean) ? clean.videoKey : rec.url) || "";
}

export function registerClipWords(app: Express, requireAgent: RequestHandler): void {
  app.get("/api/agent/clip-words", requireAgent, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const id = Number(req.query.clipId), clip = Number.isInteger(id) && id > 0 && id < 2 ** 31 ? await storage.getClip(id) : undefined, rec = clip && (await storage.getRecording(clip.recordingId));
      if (!clip || !rec) return res.status(404).json({ message: "No such clip." });
      const kept = (await rowsOf(clip.id)).find((r) => r.kind === "words"), v = kept ? (read(kept.value) as { file?: unknown } | null) : null, words = v?.file === fileOf(clip, rec) ? savedOf(v) : null;
      res.json({ ...(savedWords(clip, rec, await fixesForRecording(rec)) ?? { said: "", names: [] }), ...(words ? { words } : {}) });
    } catch (e) { console.error("[clip words]", (e as Error).message.slice(0, 160)); res.status(502).json({ message: "Couldn't read that." }); }
  });

  /** After the clip is in: { clipId } or { recordingId, startSec, endSec }, words: { from, to, words }. */
  app.post("/api/agent/clip-words", requireAgent, async (req, res) => {
    try {
      const b = req.body ?? {}, words = savedOf(b.words);
      if (!words) return res.status(400).json({ message: "Those aren't words." });
      const clip = Number.isInteger(b.clipId) && b.clipId > 0 && b.clipId < 2 ** 31 ? await storage.getClip(b.clipId) : Number.isInteger(b.recordingId) && b.recordingId > 0 && b.recordingId < 2 ** 31 ? clipAt(await storage.listClips(b.recordingId), b.startSec, b.endSec) : undefined, rec = clip && (await storage.getRecording(clip.recordingId));
      if (!clip || !rec) return res.status(404).json({ message: "No such clip." });
      await put(clip.id, "words", "", "", { file: fileOf(clip, rec), ...words });
      // What was said in a clip goes when the clip is gone.
      await db.execute(sql`delete from clip_framing where kind = 'words' and not exists (select 1 from clips where clips.id = clip_framing.clip_id)`);
      res.json({ ok: true });
    } catch (e) { console.error("[clip words]", (e as Error).message.slice(0, 160)); res.status(502).json({ message: "Couldn't keep that." }); }
  });
}
