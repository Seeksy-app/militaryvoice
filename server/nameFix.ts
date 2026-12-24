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
//
// The spelling list (22 Dec, Andrew's roadmap via PM; server/spellings.ts): apply with always:true also adds the word
// and its wrong spellings to the show's list, so new transcripts, captions and clips of that show come out right.
// Each apply is written down (what it changed, where, before and after) in "namefix-log:<email>", the last 20, and
//   GET  /api/host/name-fixes            the host's recent fixes, with what each changed
//   POST /api/host/name-fixes/:id/undo   puts back what that one fix changed, where nothing changed it since
// A clip video made again can't be un-made: Undo says so. These three come with the spelling list (spellingsOn).
import crypto from "node:crypto";
import type { Express, RequestHandler } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { recordingFamily } from "./hosting.js";
import { putRecordingObject } from "./recordingStorage.js";
import { uploadShowAsset } from "./photoStorage.js";
import { siteChanged } from "./site.js";
import { NAMEFIX, getSpellings, setSpellings, showOfRecording, spellingsOn } from "./spellings.js";
import { toSrt, toVtt } from "../shared/captions.js";
import { captionLines, hostedEpisodes, hostPosts, showTranscripts } from "../shared/schema.js";
import { addSpelling, cleanWord, fixesText, removeSpelling, savedFixes, swapName, withFix, withoutFix, type NameFix } from "../shared/spellings.js";

export { swapName, type NameFix };
export { NAMEFIX };
const LOG = "namefix-log:";
const LOG_MAX = 20;

/** Words for the clip worker's burned-in captions: the same swap, word by word. */
export const cleanFix = (raw: unknown): NameFix | null => { const v = raw as { to?: unknown; from?: unknown } | null; return savedFixes({ to: v?.to, from: v?.from })[0] ?? null; };

/** The newest fix for a recording, if one was made. The ones before it go to the worker with the show's list (fixesForRecording). */
export async function nameFixFor(recordingId: number): Promise<NameFix | null> {
  try { return cleanFix(JSON.parse((await storage.getSetting(NAMEFIX + recordingId)) || "null")); } catch { return null; }
}

/**
 * Something else that keeps the episode's words (the newsletter drafts, on hold since 21 Dec) can be told about a fix
 * here and correct its own copy. Nothing is registered yet.
 */
export const afterNameFix: ((e: { email: string; fix: NameFix; recordingIds: number[]; episodeIds: number[] }) => Promise<void>)[] = [];

/** One apply, as written down for Undo. b = before, a = after. */
export interface FixLog {
  id: string; at: string; to: string; from: string[]; recordingIds: number[]; title: string;
  show: { id: number; title: string; created: boolean; added: string[] } | null;
  t: { r: number; i: number; b: string; a: string }[];
  c: { id: number; b: string; a: string }[];
  e: { id: number; k: "title" | "description" | "guest"; b: string; a: string }[];
  s: { id: number; i: number; b: string; a: string }[];
  k: { id: number; k: string; b: string; a: string }[];
  n: { r: number; b: string; a: string }[];
  remade: number[];
  undone?: string;
}
async function readLog(email: string): Promise<FixLog[]> {
  try { const v = JSON.parse((await storage.getSetting(LOG + email)) || "[]"); return Array.isArray(v) ? (v as FixLog[]) : []; } catch { return []; }
}
const writeLog = (email: string, log: FixLog[]) => storage.setSetting(LOG + email, JSON.stringify(log.slice(0, LOG_MAX)));

/** What one fix changed, counted by place, for the screen. */
export function fixSummary(l: FixLog) {
  const by = <T,>(xs: T[], key: (x: T) => string) => new Set(xs.map(key)).size;
  return {
    id: l.id, at: l.at, to: l.to, from: l.from, title: l.title, undone: l.undone ?? null,
    show: l.show ? { id: l.show.id, title: l.show.title, added: l.show.created || l.show.added.length > 0 } : null,
    places: {
      transcript: l.t.length, captions: l.c.length, episode: l.e.length, website: l.s.length,
      clips: by(l.k, (x) => String(x.id)), remade: l.remade.length,
    },
  };
}

/** A recording's .srt and .vtt, made again from its caption lines as they are now. */
async function rewriteCaptionFiles(recs: { id: number; url: string | null }[]): Promise<void> {
  for (const r of recs) {
    const rows = (await db.select().from(captionLines).where(eq(captionLines.recordingId, r.id))).sort((a, b) => a.startMs - b.startMs)
      .map((c) => ({ startMs: c.startMs, endMs: c.endMs, speaker: c.speaker, role: c.role, text: c.text }));
    const base = String(r.url ?? "").replace(/^https?:\/\/[^/]+\//, "").replace(/\?.*$/, "").replace(/\.[a-z0-9]+$/i, "");
    if (!rows.length || !base) continue;
    await putRecordingObject(`${base}.srt`, Buffer.from(toSrt(rows)), "application/x-subrip").catch(() => {});
    await putRecordingObject(`${base}.vtt`, Buffer.from(toVtt(rows)), "text/vtt").catch(() => {});
  }
}

/**
 * Put back what one fix changed. A place is put back only while it still says what the fix wrote (anything changed
 * since is left, and counted). The words the fix added to the show's list come off it.
 */
export async function undoFix(email: string, id: string): Promise<{ ok: boolean; restored: number; changedSince: number; remadeKept: number[]; listed: boolean } | null> {
  const log = await readLog(email);
  const l = log.find((x) => x.id === id);
  if (!l) return null;
  if (l.undone) return { ok: true, restored: 0, changedSince: 0, remadeKept: [], listed: false };
  let restored = 0, changedSince = 0;
  const tally = (same: boolean) => { if (same) restored++; else changedSince++; return same; };

  // Transcripts, a recording at a time (only the host's own: the log is theirs, but check anyway).
  const recIds = Array.from(new Set(l.t.map((x) => x.r).concat(l.n.map((x) => x.r))));
  const recs = (await Promise.all(recIds.map((r) => storage.getRecording(r)))).filter((r): r is NonNullable<typeof r> => !!r && r.email.toLowerCase() === email);
  for (const r of recs) {
    const mine = l.t.filter((x) => x.r === r.id);
    if (!mine.length) continue;
    const ls = parseLines(r.transcriptJson);
    let touched = false;
    for (const x of mine) if (tally(ls[x.i] && String(ls[x.i][3]) === x.a)) { ls[x.i] = [ls[x.i][0], ls[x.i][1], ls[x.i][2], x.b]; touched = true; }
    if (touched) await storage.setTranscriptJson(r.id, JSON.stringify(ls));
  }
  for (const x of l.n) {
    if (!recs.some((r) => r.id === x.r)) continue;
    const now = (await storage.getSetting(NAMEFIX + x.r).catch(() => "")) ?? "";
    // Another name was fixed after this one: only this one comes out.
    await storage.setSetting(NAMEFIX + x.r, now === x.a ? x.b : fixesText(withoutFix(savedFixes(now), { to: l.to, from: l.from })));
  }
  // Caption lines, then the recordings' .srt and .vtt.
  const okRecs = new Set(recs.map((r) => r.id).concat(l.recordingIds));
  const caps = l.c.length ? await db.select().from(captionLines).where(inArray(captionLines.id, l.c.map((x) => x.id))) : [];
  const capRecs = new Set<number>();
  for (const x of l.c) {
    const row = caps.find((c) => c.id === x.id);
    if (row && okRecs.has(row.recordingId) && tally(row.text === x.a)) { await db.update(captionLines).set({ text: x.b }).where(eq(captionLines.id, x.id)); capRecs.add(row.recordingId); }
    else if (!row) changedSince++;
  }
  if (capRecs.size) await rewriteCaptionFiles((await Promise.all(Array.from(capRecs).map((r) => storage.getRecording(r)))).filter((r): r is NonNullable<typeof r> => !!r && r.email.toLowerCase() === email));
  // Episode title, notes and guest.
  const eps = l.e.length ? await db.select().from(hostedEpisodes).where(inArray(hostedEpisodes.id, Array.from(new Set(l.e.map((x) => x.id))))) : [];
  for (const x of l.e) {
    const row = eps.find((e) => e.id === x.id);
    if (row && row.recordingId && okRecs.has(row.recordingId) && tally(String(row[x.k] ?? "") === x.a)) { await db.update(hostedEpisodes).set({ [x.k]: x.b }).where(eq(hostedEpisodes.id, x.id)); (row as Record<string, unknown>)[x.k] = x.b; }
    else if (!row) changedSince++;
  }
  // The website's (Ask my show's) copy of the transcript.
  for (const sid of Array.from(new Set(l.s.map((x) => x.id)))) {
    const [st] = await db.select().from(showTranscripts).where(and(eq(showTranscripts.id, sid), eq(showTranscripts.email, email))).limit(1);
    const mine = l.s.filter((x) => x.id === sid);
    if (!st) { changedSince += mine.length; continue; }
    const ls = parseLines(st.lines);
    let touched = false;
    for (const x of mine) if (tally(ls[x.i] && String(ls[x.i][3]) === x.a)) { ls[x.i] = [ls[x.i][0], ls[x.i][1], ls[x.i][2], x.b]; touched = true; }
    if (touched) await db.update(showTranscripts).set({ lines: JSON.stringify(ls) }).where(eq(showTranscripts.id, sid));
  }
  // Clip words (and the .srt link, back to the old file). A remade video stays as it is.
  for (const cid of Array.from(new Set(l.k.map((x) => x.id)))) {
    const c = await storage.getClip(cid);
    const mine = l.k.filter((x) => x.id === cid);
    if (!c || c.email.trim().toLowerCase() !== email) { changedSince += mine.length; continue; }
    const patch: Record<string, string> = {};
    for (const x of mine) if (tally(String((c as Record<string, unknown>)[x.k] ?? "") === x.a)) patch[x.k] = x.b;
    if (Object.keys(patch).length) await storage.updateClip(cid, patch);
  }
  // The show's list: the spellings this fix added come off; the word too, when this fix put it there and nothing else is left on it.
  let listed = false;
  if (l.show) {
    let list = removeSpelling(await getSpellings(l.show.id), l.to, l.show.added);
    const entry = list.find((x) => x.to.toLowerCase() === l.to.toLowerCase());
    if (l.show.created && entry && !entry.from.length) list = removeSpelling(list, l.to);
    await setSpellings(l.show.id, list);
    listed = true;
  }
  l.undone = new Date().toISOString();
  await writeLog(email, log);
  if (l.e.length) await siteChanged(email);
  return { ok: true, restored, changedSince, remadeKept: l.remade, listed };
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
      // With the spelling list a correction can be a few words, or have numbers in it (a rank, a unit, an acronym).
      const listOn = await spellingsOn(email);
      const to = listOn ? cleanWord(req.body?.to) : String(req.body?.to ?? "").trim().slice(0, 60);
      if (!to || (!listOn && !new RegExp("^[\\p{L}][\\p{L}'’.-]*$", "u").test(to))) { res.status(400).json({ message: listOn ? "Type it as it should be spelled, like LaFern or 2nd Battalion." : "Type the name as it should be spelled, one word, like LaFern." }); return; }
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
      // Every change is written down (before and after) so this one fix can be undone.
      const rec: FixLog = {
        id: crypto.randomBytes(6).toString("hex"), at: new Date().toISOString(), to, from: fix.from, recordingIds: ids, title: first.title.slice(0, 120),
        show: null, t: [], c: [], e: [], s: [], k: [], n: [], remade: [],
      };
      for (const r of recs) {
        const ls = lines.get(r.id) ?? [];
        const next = ls.map((l, i) => { const s = swapName(String(l[3] ?? ""), fix); if (s.n) rec.t.push({ r: r.id, i, b: String(l[3] ?? ""), a: s.text }); return [l[0], l[1], l[2], s.text] as Line; });
        if (rec.t.some((x) => x.r === r.id)) await storage.setTranscriptJson(r.id, JSON.stringify(next));
        const was = (await storage.getSetting(NAMEFIX + r.id).catch(() => "")) ?? "";
        const now = fixesText(withFix(savedFixes(was), fix));
        await storage.setSetting(NAMEFIX + r.id, now);
        rec.n.push({ r: r.id, b: was, a: now });
      }
      for (const c of caps) { const s = swapName(c.text, fix); if (s.n) { await db.update(captionLines).set({ text: s.text }).where(eq(captionLines.id, c.id)); rec.c.push({ id: c.id, b: c.text, a: s.text }); } }
      if (rec.c.length) await rewriteCaptionFiles(recs.filter((r) => rec.c.some((x) => caps.find((c) => c.id === x.id)?.recordingId === r.id)));
      for (const e of eps) {
        const patch: Record<string, string> = {};
        for (const k of ["title", "description", "guest"] as const) { const s = swapName(String(e[k] ?? ""), fix); if (s.n) { patch[k] = s.text; rec.e.push({ id: e.id, k, b: String(e[k] ?? ""), a: s.text }); } }
        if (Object.keys(patch).length) await db.update(hostedEpisodes).set(patch).where(eq(hostedEpisodes.id, e.id));
      }
      // The website's episode page reads these same fields, and keeps them a while: tell it they changed.
      if (rec.e.length) await siteChanged(email);
      for (const e of eps) {
        const [st] = await db.select().from(showTranscripts).where(eq(showTranscripts.episodeKey, `hosted:${e.id}`)).limit(1);
        const ls = parseLines(st?.lines);
        if (!st) continue;
        const next = ls.map((l, i) => { const s = swapName(String(l[3] ?? ""), fix); if (s.n) rec.s.push({ id: st.id, i, b: String(l[3] ?? ""), a: s.text }); return [l[0], l[1], l[2], s.text] as Line; });
        if (rec.s.some((x) => x.id === st.id)) await db.update(showTranscripts).set({ lines: JSON.stringify(next) }).where(eq(showTranscripts.id, st.id));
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
        for (const [k, v] of Object.entries(patch)) rec.k.push({ id: c.id, k, b: String((c as Record<string, unknown>)[k] ?? ""), a: v });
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
      rec.remade = queued;
      // "Always spell it this way": onto the show's list, so what's made next for the show comes out right.
      let always: { showId: number; show: string; created: boolean; added: string[] } | null = null;
      if (listOn && req.body?.always === true) {
        const show = await showOfRecording(first);
        if (show) {
          const r = addSpelling(await getSpellings(show.id), to, fix.from);
          if (!r.full) {
            await setSpellings(show.id, r.list);
            rec.show = { id: show.id, title: show.title, created: r.created, added: r.added };
            always = { showId: show.id, show: show.title, created: r.created, added: r.added };
          }
        }
      }
      let undoId: string | null = null;
      if (listOn) {
        await writeLog(email, [rec, ...(await readLog(email))]).catch((err) => console.error("Fix a name: the record wasn't saved:", (err as Error).message));
        undoId = rec.id;
      }
      for (const hook of afterNameFix) await hook({ email, fix, recordingIds: ids, episodeIds: eps.map((e) => e.id) }).catch(() => {});
      res.json({ applied: true, changed, ...report, rerendering: queued, remaking: queued, wordsFixed, skipped, swapNeeded, undoId, always, alwaysNoShow: listOn && req.body?.always === true && !always });
    } catch (err) {
      console.error("Fix a name failed:", (err as Error).message);
      res.status(500).json({ message: "Couldn't fix the name just now." });
    }
  });

  /** The host's recent fixes, newest first, with what each changed (?show=<id>: only those added to that show's list, or made on its episodes). */
  app.get("/api/host/name-fixes", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").toLowerCase();
    res.setHeader("Cache-Control", "no-store");
    if (!(await spellingsOn(email))) return res.json({ on: false, fixes: [] });
    res.json({ on: true, fixes: (await readLog(email)).map(fixSummary) });
  });

  app.post("/api/host/name-fixes/:id/undo", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").toLowerCase();
    if (!(await spellingsOn(email))) return res.status(404).json({ message: "Nothing to undo." });
    try {
      const out = await undoFix(email, String(req.params.id).slice(0, 40));
      if (!out) return res.status(404).json({ message: "That fix isn't in your list any more." });
      res.json(out);
    } catch (err) {
      console.error("Undo a name fix failed:", (err as Error).message);
      res.status(500).json({ message: "Couldn't undo that just now." });
    }
  });
}
