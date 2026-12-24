/**
 * An admin moves ONE published episode to another show of the same owner, with the exact number (and title, notes and
 * cover) it should have there, or changes only the number of an episode that stays (Andrew, 24 Dec 2026: Devil Dawg
 * Double Dare becomes The Warriors' Voice).
 *
 * The row stays the same row: its id, GUID, date, sound and page of plays go along, and its own sponsor spots. Nothing is
 * told to anyone: no email, no post, no YouTube, no clips, and the apps' "there's a new episode" notice is marked as
 * already given, in the same transaction. What it looked like before is kept, and "undo" puts it back, newest change first.
 *
 * It says no, and changes nothing, unless the request names the show the episode is really on (voicedShowGuard.ts).
 */
import type { Express, RequestHandler } from "express";
import { and, eq, inArray, ne } from "drizzle-orm";
import { schemaIsReady, inTransaction } from "./storage.js";
import { hostedShows, hostedEpisodes, hostedDownloads, hostedSpots, type HostedEpisodeRow, type HostedShowRow } from "../shared/schema.js";
import { readSetting, writeSetting, type Tx } from "./settingClaim.js";
import { spotApplies, wantsBookends } from "./hosting.js";
import { wrongShow } from "./voicedShowGuard.js";

/** Everything this can change on an episode. */
const FIELDS = ["showId", "episodeNumber", "season", "title", "description", "artworkUrl", "stillJob", "introKey"] as const;
type Kept = Pick<HostedEpisodeRow, (typeof FIELDS)[number]>;
export interface ShowStep { at: string; before: Kept; after: Kept; undoneAt?: string }
type Answer = { status: number; body: object };

const stepsKey = (id: number) => `episode-to-show:${id}`;
const announcedKey = (showId: number) => `feed-announced:${showId}`;
const now = () => new Date().toISOString();
const no = (status: number, message: string): Answer => ({ status, body: { message: `${message} Nothing was changed.` } });
const keep = (e: HostedEpisodeRow): Kept => Object.fromEntries(FIELDS.map((f) => [f, e[f]])) as Kept;
const changed = (a: Kept, b: Kept) => FIELDS.filter((f) => a[f] !== b[f]);
const isOut = (e: HostedEpisodeRow) => e.status === "published" && !!e.publishedAt && Date.parse(e.publishedAt) <= Date.now() && !!(e.audioKey || e.audioUrl);
const named = (s: HostedShowRow) => ({ id: s.id, title: s.title });
const parse = <T,>(text: string, none: T): T => { try { return (JSON.parse(text || "null") as T) ?? none; } catch { return none; } };

/** The body's own words, checked. Only what was sent is changed; a string back is why not. */
export function readAsk(b: Record<string, unknown>): string | { number: number; title?: string; description?: string; showCover: boolean } {
  if (typeof b.number !== "number" || !Number.isSafeInteger(b.number) || b.number < 1 || b.number > 9999) return "Give the exact episode number (number), 1 to 9999.";
  if (b.title !== undefined && (typeof b.title !== "string" || !b.title.trim() || b.title.length > 300)) return "The title must be words, up to 300 letters.";
  if (b.description !== undefined && (typeof b.description !== "string" || b.description.length > 20000)) return "The description must be text, up to 20,000 letters.";
  if (b.showCover !== undefined && typeof b.showCover !== "boolean") return "showCover is true or false.";
  return { number: b.number, title: (b.title as string | undefined)?.trim(), description: b.description as string | undefined, showCover: b.showCover === true };
}

/** The apps' notice for these episodes counts as given on that show, so the 15-minute job stays quiet about them. */
async function markAnnounced(tx: Tx, showId: number, id: number) {
  const had = parse<{ ids: number[] } & Record<string, unknown> | null>(await readSetting(tx, announcedKey(showId), true), null);
  const eps = had ? [] : (await tx.select().from(hostedEpisodes).where(eq(hostedEpisodes.showId, showId))).filter(isOut).map((e) => e.id);
  const rec = had ?? { ids: eps, at: now(), sent: [], failed: [], episodes: {} };
  await writeSetting(tx, announcedKey(showId), JSON.stringify({ ...rec, ids: Array.from(new Set([...(rec.ids ?? []), id])).sort((a, b) => a - b) }));
}

/** The episode and both shows, held until we're done, in one order so two requests can't wait on each other. */
async function hold(tx: Tx, id: number, toId?: number) {
  const [e] = (await tx.select().from(hostedEpisodes).where(eq(hostedEpisodes.id, id)).limit(1)) as HostedEpisodeRow[];
  if (!e) return null;
  const shows = (await tx.select().from(hostedShows).where(inArray(hostedShows.id, [e.showId, ...(toId ? [toId] : [])])).orderBy(hostedShows.id).for("update")) as HostedShowRow[];
  const [held] = (await tx.select().from(hostedEpisodes).where(eq(hostedEpisodes.id, id)).for("update")) as HostedEpisodeRow[];
  return held?.showId === e.showId ? { e: held, shows } : "changed" as const;
}

const taken = async (tx: Tx, showId: number, number: number, id: number) =>
  ((await tx.select().from(hostedEpisodes).where(and(eq(hostedEpisodes.showId, showId), eq(hostedEpisodes.episodeNumber, number), ne(hostedEpisodes.id, id))).limit(1)) as HostedEpisodeRow[])[0];

/** Why this episode can't change shows right now, or "" when it can. */
async function whyStay(tx: Tx, e: HostedEpisodeRow, from: HostedShowRow, to: HostedShowRow): Promise<string> {
  if (from.email.trim().toLowerCase() !== to.email.trim().toLowerCase()) return "Those two shows have different owners.";
  if (to.archivedAt) return `"${to.title}" is archived.`;
  if (to.newFeedUrl) return `"${to.title}" has moved to another feed.`;
  if (!isOut(e)) return "Only an episode that is already out can be moved this way.";
  if (e.youtubeWanted) return "It is still set to post to YouTube.";
  if ([e.audioJob, e.bookendJob, e.videoJob, e.stillJob].some((j) => j === "queued" || j === "running")) return "Something is still being made for it.";
  const swap = parse<{ status?: string } | null>(await readSetting(tx, `voiced-swap:${e.id}`), null)?.status;
  if (swap === "queued" || swap === "running") return "Its intro and outro are still being made.";
  if (parse<{ ids?: number[] }>(await readSetting(tx, "post-clips-pending"), {}).ids?.includes(e.id)) return "It is still set to post its clips.";
  // What a listener hears must not change with the show: neither show's own intro, outro or show-wide sponsor may play on it.
  if (wantsBookends(from, e) || wantsBookends(to, { ...e, introKey: "" })) return "A show's own intro and outro would play on it. Put its voiced intro and outro on first.";
  const spots = await tx.select().from(hostedSpots).where(inArray(hostedSpots.showId, [from.id, to.id]));
  if (spots.some((s) => s.active && !s.episodeId && spotApplies(s, e))) return "A show-wide sponsor message plays on it, or would.";
  return "";
}

/** Puts `next` on the episode, and takes its plays and its own sponsor spots along when the show changes. */
async function write(tx: Tx, e: HostedEpisodeRow, next: Kept) {
  await tx.update(hostedEpisodes).set(next).where(eq(hostedEpisodes.id, e.id));
  if (next.showId === e.showId) return;
  await tx.update(hostedDownloads).set({ showId: next.showId }).where(eq(hostedDownloads.episodeId, e.id));
  await tx.update(hostedSpots).set({ showId: next.showId }).where(eq(hostedSpots.episodeId, e.id));
  await markAnnounced(tx, next.showId, e.id);
}

export function registerEpisodeToShow(app: Express, requireAdmin: RequestHandler) {
  const run = (go: (tx: Tx, id: number, b: Record<string, unknown>) => Promise<Answer>): RequestHandler => async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(404).json({ message: "No such episode." });
    try {
      await schemaIsReady();
      const out = await inTransaction((tx) => go(tx, id, (req.body ?? {}) as Record<string, unknown>));
      res.status(out.status).json(out.body);
    } catch (err) {
      console.error(`Episode ${id} to show failed:`, (err as Error).message);
      res.status(500).json({ message: "That didn't work. Nothing was changed." });
    }
  };

  // Body { showId: the show it is on, toShowId: the show it should be on (the same one: only the number changes), number,
  // title?, description?, showCover?: true for the show's cover in place of its own, dryRun }. A dry run unless dryRun is false.
  app.post("/api/admin/hosted-episodes/:id/to-show", requireAdmin, run(async (tx, id, b) => {
    const ask = readAsk(b);
    if (typeof ask === "string") return no(400, ask);
    const toId = b.toShowId;
    if (typeof toId !== "number" || !Number.isSafeInteger(toId) || toId <= 0) return no(400, "Say which show it goes to (toShowId).");
    const h = await hold(tx, id, toId);
    if (!h) return no(404, "No such episode.");
    if (h === "changed") return no(409, "That episode just changed. Look again.");
    const { e } = h, from = h.shows.find((s) => s.id === e.showId), to = h.shows.find((s) => s.id === toId);
    const wrong = wrongShow(b.showId, from);
    if (wrong) return wrong;
    if (!from || !to) return no(404, "The show it should go to doesn't exist.");
    const moving = to.id !== from.id;
    if (!moving && (ask.title !== undefined || ask.description !== undefined || ask.showCover)) return no(400, "An episode that stays on its show only gets a new number here.");
    const why = moving ? await whyStay(tx, e, from, to) : "";
    if (why) return no(409, why);
    const other = await taken(tx, to.id, ask.number, id);
    if (other) return no(409, `Number ${ask.number} is taken on "${to.title}" by episode ${other.id}.`);
    const before = keep(e);
    const after: Kept = { ...before, showId: to.id, episodeNumber: ask.number,
      ...(moving ? { season: to.showType === "serial" ? e.season : null, introKey: "" } : {}),
      ...(ask.title !== undefined ? { title: ask.title } : {}), ...(ask.description !== undefined ? { description: ask.description } : {}),
      // "done", so the worker doesn't take a still from the video for it.
      ...(ask.showCover ? { artworkUrl: "", stillJob: "done" } : {}) };
    const fields = changed(before, after);
    const answer = { episodeId: id, guid: e.guid, publishedAt: e.publishedAt, from: named(from), to: named(to), changes: Object.fromEntries(fields.map((f) => [f, { before: before[f], after: after[f] }])) };
    if (b.dryRun !== false) return { status: 200, body: { dryRun: true, ...answer } };
    if (!fields.length) return { status: 200, body: { done: true, ...answer } };
    const steps = parse<ShowStep[]>(await readSetting(tx, stepsKey(id), true), []);
    await write(tx, e, after);
    await writeSetting(tx, stepsKey(id), JSON.stringify([...steps, { at: now(), before, after }]));
    return { status: 200, body: { done: true, ...answer } };
  }));

  // Puts back the newest change that still stands. Body { showId: the show it is on now, dryRun }. A dry run unless dryRun
  // is false. Words or a cover someone changed since then stay as they are, and the answer says which ("leftAlone").
  app.post("/api/admin/hosted-episodes/:id/to-show/undo", requireAdmin, run(async (tx, id, b) => {
    const steps = parse<ShowStep[]>(await readSetting(tx, stepsKey(id), true), []);
    const at = steps.map((s) => !s.undoneAt).lastIndexOf(true), step = steps[at];
    const h = await hold(tx, id, step?.before.showId);
    if (!h) return no(404, "No such episode.");
    if (h === "changed") return no(409, "That episode just changed. Look again.");
    const { e } = h, on = h.shows.find((s) => s.id === e.showId);
    const wrong = wrongShow(b.showId, on);
    if (wrong) return wrong;
    if (!step) return no(409, "There is nothing to put back for that episode.");
    const back = h.shows.find((s) => s.id === step.before.showId);
    if (!on || !back) return no(409, "The show it came from is gone.");
    const is = keep(e);
    if (is.showId !== step.after.showId || is.episodeNumber !== step.after.episodeNumber) return no(409, "Its show or number was changed again since then.");
    const other = step.before.episodeNumber === null ? undefined : await taken(tx, back.id, step.before.episodeNumber, id);
    if (other) return no(409, `Number ${step.before.episodeNumber} is taken on "${back.title}" by episode ${other.id}. Undo that one first.`);
    const mine = changed(step.before, step.after), leftAlone = mine.filter((f) => is[f] !== step.after[f]);
    const next = { ...is, ...Object.fromEntries(mine.filter((f) => !leftAlone.includes(f)).map((f) => [f, step.before[f]])) } as Kept;
    const answer = { episodeId: id, guid: e.guid, from: named(on), to: named(back), changes: Object.fromEntries(changed(is, next).map((f) => [f, { before: is[f], after: next[f] }])), leftAlone };
    if (b.dryRun !== false) return { status: 200, body: { dryRun: true, ...answer } };
    await write(tx, e, next);
    await writeSetting(tx, stepsKey(id), JSON.stringify(steps.map((s, i) => (i === at ? { ...s, undoneAt: now() } : s))));
    return { status: 200, body: { restored: true, ...answer } };
  }));
}
