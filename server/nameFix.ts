// Fix a name (18 Dec 2026, Andrew via PM, after "LaFern" came out as LaFerne, Laverne and LaVerne in Riccoh's #338).
//
// A speech-to-text pass spells a name a few ways in one conversation. This corrects one name, everywhere it is kept
// for ONE episode (a Library recording and its clean and edited copies): the stored transcript, the live caption
// lines (and the .srt and .vtt made from them), the podcast episode's title, notes and guest, and the clips the
// caller names. The clip worker burns captions from a fresh speech-to-text pass on every remake, so it cannot read
// any of that; it reads the saved fix ("namefix:<recording id>") and applies it to the words it burns in.
//
//   POST /api/host/recordings/:id/fix-name  { to, variants?, apply?, clipIds?, wordsOnlyClipIds? }
//   - without variants: the likely misspellings found (names in the transcript close to `to`), each with the line it is in. Nothing changed.
//   - with variants (picked, plus any the host typed): a preview of every place they appear. Nothing changes until apply is true.
//   - apply: replaces them and saves the fix for the worker. A clip in clipIds gets its words fixed and its video made again,
//     but only when the name is in the video (spoken inside the clip, or in its title or subtitle); a clip in wordsOnlyClipIds
//     gets its words fixed and keeps its video. Any other clip is left alone.
//   Only the signed-in host's own recording, and the clips and episodes made from it, can be reached (the 404 below).
import type { Express, RequestHandler } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { recordingFamily } from "./hosting.js";
import { putRecordingObject } from "./recordingStorage.js";
import { uploadShowAsset } from "./photoStorage.js";
import { toSrt, toVtt } from "../shared/captions.js";
import { captionLines, hostedEpisodes, hostPosts, showTranscripts } from "../shared/schema.js";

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

const EDGE = new RegExp("^[^\\p{L}\\p{N}]+|[^\\p{L}\\p{N}]+$", "gu");
const stampOf = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/** About six words either side of the spelling: "…welcome Laverne to the show…". */
function snippetAround(text: string, word: string): string {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const i = words.findIndex((w) => w.replace(EDGE, "") === word || w.includes(word));
  if (i < 0) return text.slice(0, 70);
  const from = Math.max(0, i - 6), to = Math.min(words.length, i + 6);
  return `${from > 0 ? "…" : ""}${words.slice(from, to).join(" ")}${to < words.length ? "…" : ""}`.slice(0, 160);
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

      // 1. No variants given: the names in the transcript that look like a misspelling of `to`, each with the line it is in.
      const given = Array.isArray(req.body?.variants) ? (req.body.variants as unknown[]).filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean) : [];
      if (!given.length) {
        const seen = new Map<string, { count: number; at: string; snippet: string }>();
        const look = (t: string, at: string) => {
          for (const w of t.match(new RegExp("\\p{Lu}[\\p{L}'’-]+", "gu")) ?? []) {
            if (w === to || w.length < 4 || lev(w.toLowerCase(), to.toLowerCase()) > 2) continue;
            const e = seen.get(w) ?? { count: 0, at, snippet: snippetAround(t, w) };
            e.count++; seen.set(w, e);
          }
        };
        const haveTranscript = Array.from(lines.values()).some((ls) => ls.length);
        for (const ls of Array.from(lines.values())) for (const l of ls) look(String(l[3] ?? ""), stampOf(Number(l[0])));
        if (!haveTranscript) for (const c of caps) look(c.text, stampOf(c.startMs / 1000));
        for (const e of eps) look(`${e.title} ${e.description} ${e.guest}`, "episode");
        res.json({ to, candidates: Array.from(seen, ([word, v]) => ({ spelling: word, word, count: v.count, at: v.at, firstAt: v.at, snippet: v.snippet })).sort((a, b) => b.count - a.count) });
        return;
      }

      const fix: NameFix | null = cleanFix({ to, from: given });
      if (!fix) { res.status(400).json({ message: "Pick at least one spelling to change." }); return; }
      const renderClips = req.body?.render !== false;
      const ids2 = (v: unknown) => new Set(Array.isArray(v) ? (v as unknown[]).map(Number).filter(Number.isInteger) : []);
      const wantClips = ids2(req.body?.clipIds), wordsOnly = ids2(req.body?.wordsOnlyClipIds);
      Array.from(wordsOnly).forEach((x) => wantClips.delete(x));
      // Only this host's own clips on this episode: anything else named is refused, never skipped quietly.
      const own = clips.filter((c) => c.email.trim().toLowerCase() === email);
      const named = new Set([...Array.from(wantClips), ...Array.from(wordsOnly)]);
      const mine = own.filter((c) => named.has(c.id));
      if (mine.length !== named.size) { res.status(400).json({ message: "One of those clips isn't on this episode." }); return; }

      // 2. What would change.
      const hits = (t: unknown) => swapName(String(t ?? ""), fix).n;
      const report = {
        to, variants: fix.from, recordings: ids,
        published: eps.some((e) => e.status === "published"),
        counts: { transcript: 0, title: 0, notes: 0, guest: 0, captions: caps.filter((c) => hits(c.text)).length },
        titleBefore: "", titleAfter: "",
        transcript: [] as { recordingId: number; at: string; was: string }[],
        liveCaptions: caps.filter((c) => swapName(c.text, fix).n).length,
        episodes: [] as { id: number; fields: string[] }[],
        clips: [] as { id: number; title: string; fields: string[]; inTranscriptWindow: boolean; burned: boolean; willRender: boolean; posts: { postId: number; platform: string; shape: string; state: "scheduled" | "posted"; at: string }[] }[],
        remakeCredits: 0,
      };
      const hitTimes: [number, number][] = [];
      for (const [rid, ls] of Array.from(lines)) for (const l of ls) {
        const n = hits(l[3]);
        if (n) { report.counts.transcript += n; report.transcript.push({ recordingId: rid, at: stampOf(Number(l[0])), was: String(l[3]).slice(0, 80) }); hitTimes.push([Number(l[0]), Number(l[1])]); }
      }
      for (const e of eps) {
        const f = (["title", "description", "guest"] as const).filter((k) => hits(e[k]));
        if (f.length) report.episodes.push({ id: e.id, fields: [...f] });
        report.counts.title += hits(e.title); report.counts.notes += hits(e.description); report.counts.guest += hits(e.guest);
        if (hits(e.title) && !report.titleBefore) { report.titleBefore = e.title; report.titleAfter = swapName(e.title, fix).text; }
      }
      const srts = new Map<number, string>();
      for (const c of clips) srts.set(c.id, await readSrt(c.subtitlesUrl));
      const posts = own.length ? await db.select().from(hostPosts).where(and(eq(hostPosts.email, email), eq(hostPosts.kind, "clip"), inArray(hostPosts.refId, own.map((c) => c.id)))) : [];
      let clipWords = 0;
      for (const c of own) {
        const f: string[] = (["title", "subtitle", "caption", "transcript"] as const).filter((k) => hits((c as Record<string, unknown>)[k]));
        if (hits(srts.get(c.id))) f.push("srt");
        const inWin = hitTimes.some(([a, z]) => a < c.endSec && z > c.startSec);
        // The name is in the video when it's spoken inside the clip (its captions) or written in its title or subtitle.
        const burned = inWin || hits(c.title) > 0 || hits(c.subtitle) > 0;
        if (!f.length && !inWin) continue;
        if (named.has(c.id)) for (const k of ["title", "subtitle", "caption", "transcript"] as const) clipWords += hits((c as Record<string, unknown>)[k]);
        const mine2 = posts.filter((p) => p.refId === c.id && (p.status === "scheduled" || p.status === "sent")).flatMap((p) =>
          p.platforms.split(",").map((x) => x.trim()).filter(Boolean).map((platform) => ({ postId: p.id, platform, shape: p.shape, state: (p.status === "scheduled" ? "scheduled" : "posted") as "scheduled" | "posted", at: p.status === "scheduled" ? p.scheduledAt : p.createdAt })));
        report.clips.push({ id: c.id, title: c.title, fields: [...f], inTranscriptWindow: inWin, burned, willRender: wantClips.has(c.id) && burned && renderClips, posts: mine2 });
      }
      const changed = report.counts.transcript + report.counts.title + report.counts.notes + report.counts.guest + clipWords;
      if (req.body?.apply !== true) { res.json({ preview: true, changed, ...report }); return; }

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
      const queued: number[] = [], skipped: { id: number; why: string }[] = [], wordsFixed: number[] = [];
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
        const burned = hitTimes.some(([a, z]) => a < c.endSec && z > c.startSec) || hits(c.title) > 0 || hits(c.subtitle) > 0;
        const remake = wantClips.has(c.id) && renderClips;
        if (!remake || !burned) {
          if (Object.keys(patch).length) await storage.updateClip(c.id, patch);
          wordsFixed.push(c.id);
          if (remake && !burned) skipped.push({ id: c.id, why: "the name isn't in its video" });
          continue;
        }
        if (c.editStatus === "queued" || c.editStatus === "running") { if (Object.keys(patch).length) await storage.updateClip(c.id, patch); skipped.push({ id: c.id, why: "already being remade" }); continue; }
        await storage.updateClip(c.id, { ...patch, editTitle: title, editSubtitle: subtitle, editStatus: "queued", editError: "", editAt: new Date().toISOString() });
        queued.push(c.id);
      }
      // A scheduled post of a clip being remade still holds the old video until the host swaps it.
      const swapNeeded = report.clips.filter((c) => queued.includes(c.id)).flatMap((c) => c.posts.filter((p) => p.state === "scheduled").map((p) => ({ clipId: c.id, postId: p.postId, platform: p.platform, shape: p.shape, at: p.at })));
      res.json({ applied: true, changed, ...report, rerendering: queued, remaking: queued, wordsFixed, skipped, swapNeeded });
    } catch (err) {
      console.error("Fix a name failed:", (err as Error).message);
      res.status(500).json({ message: "Couldn't fix the name just now." });
    }
  });
}
