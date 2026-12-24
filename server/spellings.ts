// A show's spelling list ("Always spell it this way", Andrew's 22 Dec roadmap via PM): the words it spells its own way,
// with the wrong spellings a speech-to-text pass gives them. Kept per show in site_settings ("spellings:<show id>"), so
// it is additive and comes off by deleting the setting. The rules (cleaning, adding, the swap) are in shared/spellings.ts.
//
// Where it is used: the right spellings go to live captions as words to expect (server/liveCaptions.ts); the wrong
// ones are swapped in new transcripts (the clip worker's, Ask my show's), new live caption lines and new clips
// (server/routes.ts, server/askShow.ts), and the worker is sent them for the words it burns in.
//
// Switch: "spellings:mode" = "only" (the default: the accounts in "spellings:only", else the newsletter's list, which is
// the Marine OCS account), "everyone" or "off". Off = none of the above happens and the screens don't show it.
import type { Express, Request, RequestHandler, Response } from "express";
import { eq } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { ownerShows } from "./hostShows.js";
import { hostedEpisodes } from "../shared/schema.js";
import { keptShow } from "./recordingShows.js";
import { pickRecordingShow } from "../shared/recordingShow.js";
import { SPELLINGS_MAX, addSpelling, cleanList, cleanWord, fixesOf, keytermsOf, removeSpelling, fixesNow, savedFixes, swapAll, type NameFix, type Spelling } from "../shared/spellings.js";

/** Transcript lines ([start, end, speaker, text]) with the corrections made; `n` counts them. */
export function fixLines<T extends [number, number, string, string]>(lines: T[], fixes: NameFix[]): { lines: T[]; n: number } {
  if (!fixes.length) return { lines, n: 0 };
  let n = 0;
  const out = lines.map((l) => { const s = swapAll(String(l[3] ?? ""), fixes); n += s.n; return (s.n ? [l[0], l[1], l[2], s.text] : l) as T; });
  return { lines: out, n };
}

export const SPELLINGS = "spellings:";
const MODE_KEY = "spellings:mode";
const ONLY_KEY = "spellings:only";
const OCS_KEY = "newsletter:only";

const norm = (e: string) => String(e ?? "").trim().toLowerCase();

async function accountsOf(key: string): Promise<string[] | null> {
  const raw = await storage.getSetting(key).catch(() => null);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return null;
    return v.map((a) => norm(typeof a === "string" ? a : (a as { email?: string })?.email ?? "")).filter(Boolean);
  } catch {
    return raw.split(/[,\s]+/).map(norm).filter(Boolean);
  }
}

/** Whether this account has the spelling list. */
export async function spellingsOn(email: string): Promise<boolean> {
  const e = norm(email);
  if (!e) return false;
  const mode = ((await storage.getSetting(MODE_KEY).catch(() => null)) ?? "").trim().toLowerCase() || "only";
  if (mode === "everyone") return true;
  if (mode !== "only") return false;
  const list = (await accountsOf(ONLY_KEY)) ?? (await accountsOf(OCS_KEY)) ?? [];
  return list.includes(e);
}

export async function getSpellings(showId: number): Promise<Spelling[]> {
  try { return cleanList(JSON.parse((await storage.getSetting(SPELLINGS + showId)) || "[]")); } catch { return []; }
}
export async function setSpellings(showId: number, list: Spelling[]): Promise<Spelling[]> {
  const clean = cleanList(list);
  await storage.setSetting(SPELLINGS + showId, JSON.stringify(clean));
  forget();
  return clean;
}

/** The show a recording is for: the one it was published to, else the one its title starts with. Null when it can't tell. */
export async function showOfRecording(rec: { id: number; email: string; title: string }): Promise<{ id: number; title: string } | null> {
  const shows = await ownerShows(norm(rec.email));
  if (!shows.length) return null;
  const eps = await db.select({ showId: hostedEpisodes.showId }).from(hostedEpisodes).where(eq(hostedEpisodes.recordingId, rec.id)).catch(() => []);
  return pickRecordingShow(shows, [...eps.map((e) => e.showId), ...(await keptShow(rec.id))], rec.title) ?? (shows.length === 1 ? shows[0] : null);
}

// A minute's memory: the caption agent sends lines every few seconds.
const cache = new Map<string, { at: number; v: NameFix[] }>();
const forget = () => cache.clear();
async function remembered(key: string, make: () => Promise<NameFix[]>): Promise<NameFix[]> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.v;
  const v = await make().catch(() => []);
  cache.set(key, { at: Date.now(), v });
  if (cache.size > 500) cache.delete(cache.keys().next().value as string);
  return v;
}

/** Where an episode's own name fixes are kept (server/nameFix.ts). */
export const NAMEFIX = "namefix:";

/**
 * The corrections for a recording's words: every name the host fixed in this episode, then the show's list. The fixes
 * are for any account, and are read fresh each time: a clip is made again right after one is saved.
 */
export async function fixesForRecording(rec: { id: number; email: string; title: string } | undefined | null): Promise<NameFix[]> {
  if (!rec) return [];
  const own = fixesNow(savedFixes(await storage.getSetting(NAMEFIX + rec.id).catch(() => null)));
  return [...own, ...(await showFixes(rec))];
}

/** The corrections on a recording's show's list; none while the account doesn't have the list. */
export async function showFixes(rec: { id: number; email: string; title: string } | undefined | null): Promise<NameFix[]> {
  if (!rec) return [];
  return remembered(`r${rec.id}:${rec.title}`, async () => {
    if (!(await spellingsOn(rec.email))) return [];
    const show = await showOfRecording(rec);
    return show ? fixesOf(await getSpellings(show.id)) : [];
  });
}

/** The corrections for an Ask my show transcript ("hosted:<episode id>", or an RSS one when the host has only one show). */
export async function fixesForEpisodeKey(email: string, key: string): Promise<NameFix[]> {
  if (!(await spellingsOn(email))) return [];
  const m = /^hosted:(\d+)$/.exec(key);
  let showId = 0;
  if (m) {
    const [e] = await db.select({ showId: hostedEpisodes.showId }).from(hostedEpisodes).where(eq(hostedEpisodes.id, Number(m[1]))).limit(1);
    showId = e?.showId ?? 0;
  } else {
    const shows = await ownerShows(norm(email));
    if (shows.length === 1) showId = shows[0].id;
  }
  return showId ? fixesOf(await getSpellings(showId)) : [];
}

/** Words for the live captions to expect: the show the studio is for (by its title), else all the host's shows. */
export async function keytermsForStudio(email: string, title: string): Promise<string[]> {
  if (!(await spellingsOn(email))) return [];
  const shows = await ownerShows(norm(email));
  const show = pickRecordingShow(shows, [], title) ?? (shows.length === 1 ? shows[0] : null);
  const lists = show ? [await getSpellings(show.id)] : await Promise.all(shows.map((s) => getSpellings(s.id)));
  return keytermsOf(lists.flat());
}

/**
 * The host's screen:
 *   GET    /api/host/spellings/on                     { on }: whether to show the list and "Always spell it this way"
 *   GET    /api/host/hosting/shows/:id/spellings      { words: [{ to, from[] }], max }
 *   POST   /api/host/hosting/shows/:id/spellings      { to, from? }: add a word, or more wrong spellings for one
 *   DELETE /api/host/hosting/shows/:id/spellings      { to, from? }: take a word off, or only those wrong spellings
 * Nothing already made changes when the list does: Fix a misspelled name is for that.
 */
export function registerSpellings(app: Express, requireHostSession: RequestHandler): void {
  const who = (req: Request) => norm(getSessionEmail(req) ?? "");
  const mine = async (req: Request, res: Response) => {
    const email = who(req);
    if (!(await spellingsOn(email))) { res.status(404).json({ message: "No such show." }); return null; }
    const show = (await ownerShows(email)).find((s) => s.id === Number(req.params.id));
    if (!show) { res.status(404).json({ message: "No such show." }); return null; }
    return show;
  };
  const words = (raw: unknown) => (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : []).map(cleanWord).filter(Boolean);

  app.get("/api/host/spellings/on", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ on: await spellingsOn(who(req)) });
  });
  app.get("/api/host/hosting/shows/:id/spellings", requireHostSession, async (req, res) => {
    const show = await mine(req, res);
    if (!show) return;
    res.setHeader("Cache-Control", "no-store");
    res.json({ words: await getSpellings(show.id), max: SPELLINGS_MAX });
  });
  app.post("/api/host/hosting/shows/:id/spellings", requireHostSession, async (req, res) => {
    const show = await mine(req, res);
    if (!show) return;
    const to = cleanWord(req.body?.to);
    if (!to) return res.status(400).json({ message: "Type it as it should be spelled, like LaFern or 2nd Battalion." });
    const r = addSpelling(await getSpellings(show.id), to, words(req.body?.from));
    if (r.full) return res.status(400).json({ message: `A show's list holds ${SPELLINGS_MAX} words. Take one off to add this.` });
    res.json({ words: await setSpellings(show.id, r.list), created: r.created, added: r.added });
  });
  app.delete("/api/host/hosting/shows/:id/spellings", requireHostSession, async (req, res) => {
    const show = await mine(req, res);
    if (!show) return;
    const from = words(req.body?.from);
    res.json({ words: await setSpellings(show.id, removeSpelling(await getSpellings(show.id), String(req.body?.to ?? ""), from.length ? from : undefined)) });
  });
}
