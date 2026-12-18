// Fix a name (18 Dec 2026, Andrew via PM, after "LaFern" came out as LaFerne, Laverne and LaVerne in Riccoh's #338).
//
// A speech-to-text pass spells a name a few ways in one conversation. This corrects one name, everywhere it is kept
// for ONE episode (a Library recording and its clean and edited copies): the stored transcript, the live caption
// lines (and the .srt and .vtt made from them), the podcast episode's title, notes and guest, and the clips the
// caller names. The clip worker burns captions from a fresh speech-to-text pass on every remake, so it cannot read
// any of that; it reads the saved fix ("namefix:<recording id>") and applies it to the words it burns in.
//
//   POST /api/host/recordings/:id/fix-name  { to, variants?, apply?, clipIds? }
//   - without variants: the likely misspellings found (names in the transcript close to `to`), nothing changed.
//   - with variants: a preview of every place they appear. Nothing changes until apply is true.
//   - apply: replaces them, saves the fix for the worker, and re-renders only the clips in clipIds.
import type { Express, RequestHandler } from "express";
import { eq, inArray } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { recordingFamily } from "./hosting.js";
import { putRecordingObject } from "./recordingStorage.js";
import { uploadShowAsset } from "./photoStorage.js";
import { toSrt, toVtt } from "../shared/captions.js";
import { captionLines, hostedEpisodes, showTranscripts } from "../shared/schema.js";

export const NAMEFIX = "namefix:";
export interface NameFix { to: string; from: string[] }

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const WORD = (list: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map(esc).join("|")})(?![\\p{L}\\p{N}])`, "giu");

/** The text with each variant swapped for `to` (ALL CAPS stays all caps); `n` counts the swaps. */
export function swapName(text: string, fix: NameFix): { text: string; n: number } {
  const from = fix.from.filter((v) => v && v !== fix.to);
  if (!from.length || !text) return { text, n: 0 };
  let n = 0;
  const out = text.replace(WORD(from), (m) => {
    if (m === fix.to) return m;
    n++;
    return m.length > 1 && m === m.toUpperCase() && m !== m.toLowerCase() ? fix.to.toUpperCase() : fix.to;
  });
  return { text: out, n };
}

/** Words for the clip worker's burned-in captions: the same swap, word by word. */
export function cleanFix(raw: unknown): NameFix | null {
  const v = raw as { to?: unknown; from?: unknown } | null;
  const to = typeof v?.to === "string" ? v.to.trim().slice(0, 60) : "";
  const from = Array.isArray(v?.from) ? v!.from.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, 60)).filter((x) => x && x !== to).slice(0, 12) : [];
  return to && from.length ? { to, from } : null;
}

/** The saved fix for a recording, if one was made. */
export async function nameFixFor(recordingId: number): Promise<NameFix | null> {
  try { return cleanFix(JSON.parse((await storage.getSetting(NAMEFIX + recordingId)) || "null")); } catch { return null; }
}

function lev(a: string, b: string): number {
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** A clip's downloadable .srt (made when the clip was first cut), as text; "" if it has none or can't be read. */
async function readSrt(url: string | null | undefined): Promise<string> {
  if (!url || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/show-assets\//i.test(url)) return "";
  try { const r = await fetch(url); return r.ok ? await r.text() : ""; } catch { return ""; }
}

type Line = [number, number, string, string];
const parseLines = (s: string | null | undefined): Line[] => { try { const v = JSON.parse(s || "[]"); return Array.isArray(v) ? (v as Line[]) : []; } catch { return []; } };

export function registerNameFix(app: Express, requireHostSession: RequestHandler) {
  app.post("/api/host/recordings/:id/fix-name", requireHostSession, async (req, res) => {
    try {
      const email = (getSessionEmail(req) ?? "").toLowerCase();
      const id = Number(req.params.id);
      const first = Number.isInteger(id) ? await storage.getRecording(id) : undefined;
      if (!first || first.email.toLowerCase() !== email) { res.status(404).json({ message: "That recording isn't in your Library." }); return; }
      const to = String(req.body?.to ?? "").trim().slice(0, 60);
      if (!to || !new RegExp("^[\\p{L}][\\p{L}'’.-]*$", "u").test(to)) { res.status(400).json({ message: "Type the name as it should be spelled, one word, like LaFern." }); return; }
      const family = await recordingFamily(id);
      const recs = family.length ? family : [first];
      const ids = recs.map((r) => r.id);

      const lines = new Map(recs.map((r) => [r.id, parseLines(r.transcriptJson)] as const));
      const caps = ids.length ? await db.select().from(captionLines).where(inArray(captionLines.recordingId, ids)) : [];
      const eps = ids.length ? await db.select().from(hostedEpisodes).where(inArray(hostedEpisodes.recordingId, ids)) : [];
      const clips = (await Promise.all(ids.map((r) => storage.listClips(r)))).flat();

      // 1. No variants given: the names in the transcript that look like a misspelling of `to`.
      const given = Array.isArray(req.body?.variants) ? (req.body.variants as unknown[]).filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean) : [];
      if (!given.length) {
        const seen = new Map<string, { count: number; at: string }>();
        const look = (t: string, at: string) => {
          for (const w of t.match(new RegExp("\\p{Lu}[\\p{L}'’-]+", "gu")) ?? []) {
            if (w === to || w.length < 4 || lev(w.toLowerCase(), to.toLowerCase()) > 2) continue;
            const e = seen.get(w) ?? { count: 0, at };
            e.count++; seen.set(w, e);
          }
        };
        for (const ls of Array.from(lines.values())) for (const l of ls) look(String(l[3] ?? ""), `${Math.floor(Number(l[0]) / 60)}:${String(Math.floor(Number(l[0]) % 60)).padStart(2, "0")}`);
        for (const c of caps) look(c.text, `${Math.floor(c.startMs / 60000)}:${String(Math.floor((c.startMs / 1000) % 60)).padStart(2, "0")}`);
        for (const e of eps) look(`${e.title} ${e.description} ${e.guest}`, "episode");
        res.json({ to, candidates: Array.from(seen, ([word, v]) => ({ word, count: v.count, firstAt: v.at })).sort((a, b) => b.count - a.count) });
        return;
      }

      const fix: NameFix | null = cleanFix({ to, from: given });
      if (!fix) { res.status(400).json({ message: "Pick at least one spelling to change." }); return; }
      const renderClips = req.body?.render !== false;
      const wantClips = new Set(Array.isArray(req.body?.clipIds) ? (req.body.clipIds as unknown[]).map(Number).filter(Number.isInteger) : []);
      const mine = clips.filter((c) => wantClips.has(c.id));
      if (mine.length !== wantClips.size) { res.status(400).json({ message: "One of those clips isn't on this episode." }); return; }

      // 2. What would change.
      const report = {
        to, variants: fix.from, recordings: ids,
        transcript: [] as { recordingId: number; at: string; was: string }[],
        liveCaptions: caps.filter((c) => swapName(c.text, fix).n).length,
        episodes: [] as { id: number; fields: string[] }[],
        clips: [] as { id: number; fields: string[]; inTranscriptWindow: boolean; willRender: boolean }[],
      };
      const stamp = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
      const hitTimes: [number, number][] = [];
      for (const [rid, ls] of Array.from(lines)) for (const l of ls) {
        if (swapName(String(l[3] ?? ""), fix).n) { report.transcript.push({ recordingId: rid, at: stamp(Number(l[0])), was: String(l[3]).slice(0, 80) }); hitTimes.push([Number(l[0]), Number(l[1])]); }
      }
      for (const e of eps) {
        const f = (["title", "description", "guest"] as const).filter((k) => swapName(String(e[k] ?? ""), fix).n);
        if (f.length) report.episodes.push({ id: e.id, fields: [...f] });
      }
      const srts = new Map<number, string>();
      for (const c of clips) srts.set(c.id, await readSrt(c.subtitlesUrl));
      for (const c of clips) {
        const f: string[] = (["title", "subtitle", "caption", "transcript"] as const).filter((k) => swapName(String((c as Record<string, unknown>)[k] ?? ""), fix).n);
        if (swapName(srts.get(c.id) ?? "", fix).n) f.push("srt");
        const inWin = hitTimes.some(([a, z]) => a < c.endSec && z > c.startSec);
        if (f.length || inWin) report.clips.push({ id: c.id, fields: [...f], inTranscriptWindow: inWin, willRender: wantClips.has(c.id) });
      }
      if (req.body?.apply !== true) { res.json({ preview: true, ...report }); return; }

      // 3. Apply. Transcript, live captions, the .srt/.vtt, episode text, the saved fix for the worker, then the named clips.
      for (const r of recs) {
        const ls = lines.get(r.id) ?? [];
        if (ls.some((l) => swapName(String(l[3] ?? ""), fix).n)) await storage.setTranscriptJson(r.id, JSON.stringify(ls.map((l) => [l[0], l[1], l[2], swapName(String(l[3] ?? ""), fix).text])));
        await storage.setSetting(NAMEFIX + r.id, JSON.stringify(fix));
      }
      for (const c of caps) { const s = swapName(c.text, fix); if (s.n) await db.update(captionLines).set({ text: s.text }).where(eq(captionLines.id, c.id)); }
      for (const r of recs) {
        const own = caps.filter((c) => c.recordingId === r.id).sort((a, b) => a.startMs - b.startMs).map((c) => ({ startMs: c.startMs, endMs: c.endMs, speaker: c.speaker, role: c.role, text: swapName(c.text, fix).text }));
        const base = String(r.url ?? "").replace(/^https?:\/\/[^/]+\//, "").replace(/\?.*$/, "").replace(/\.[a-z0-9]+$/i, "");
        if (own.length && base) {
          await putRecordingObject(`${base}.srt`, Buffer.from(toSrt(own)), "application/x-subrip").catch(() => {});
          await putRecordingObject(`${base}.vtt`, Buffer.from(toVtt(own)), "text/vtt").catch(() => {});
        }
      }
      for (const e of eps) {
        const patch: Record<string, string> = {};
        for (const k of ["title", "description", "guest"] as const) { const s = swapName(String(e[k] ?? ""), fix); if (s.n) patch[k] = s.text; }
        if (Object.keys(patch).length) await db.update(hostedEpisodes).set(patch).where(eq(hostedEpisodes.id, e.id));
      }
      for (const e of eps) {
        const [st] = await db.select().from(showTranscripts).where(eq(showTranscripts.episodeKey, `hosted:${e.id}`)).limit(1);
        const ls = parseLines(st?.lines);
        if (st && ls.some((l) => swapName(String(l[3] ?? ""), fix).n)) await db.update(showTranscripts).set({ lines: JSON.stringify(ls.map((l) => [l[0], l[1], l[2], swapName(String(l[3] ?? ""), fix).text])) }).where(eq(showTranscripts.id, st.id));
      }
      const queued: number[] = [], skipped: { id: number; why: string }[] = [];
      for (const c of mine) {
        const patch: Record<string, string> = {};
        for (const k of ["title", "subtitle", "caption", "transcript"] as const) { const s = swapName(String((c as Record<string, unknown>)[k] ?? ""), fix); if (s.n) patch[k] = s.text; }
        // The clip's downloadable .srt: a corrected copy under a new name (public links are cached for a year, so no overwrite).
        const srt = swapName(srts.get(c.id) ?? "", fix);
        if (srt.n) {
          try { patch.subtitlesUrl = await uploadShowAsset(`clips/${Date.now()}-${Math.random().toString(16).slice(2, 12)}-${c.recordingId}-name${c.id}.srt`, Buffer.from(srt.text), "text/plain"); }
          catch (err) { console.error("Fix a name: the clip's .srt wasn't saved:", (err as Error).message); }
        }
        const title = patch.title ?? c.title, subtitle = patch.subtitle ?? c.subtitle;
        if (!renderClips) { if (Object.keys(patch).length) await storage.updateClip(c.id, patch); continue; }
        if (c.editStatus === "queued" || c.editStatus === "running") { if (Object.keys(patch).length) await storage.updateClip(c.id, patch); skipped.push({ id: c.id, why: "already being remade" }); continue; }
        await storage.updateClip(c.id, { ...patch, editTitle: title, editSubtitle: subtitle, editStatus: "queued", editError: "", editAt: new Date().toISOString() });
        queued.push(c.id);
      }
      res.json({ applied: true, ...report, rerendering: queued, skipped });
    } catch (err) {
      console.error("Fix a name failed:", (err as Error).message);
      res.status(500).json({ message: "Couldn't fix the name just now." });
    }
  });
}
