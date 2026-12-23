// The studio's saved scripts, changed one at a time, and the older versions of its notes and scripts (PM, 23 Dec 2026).
// Two windows can be open on one studio (a co-host, a second computer, somebody helping). A window used to send its whole
// list with every change, so one with an old list wiped out scripts another had saved. Now each save names one script,
// and every change to a studio's notes or scripts waits its turn (locked), so two at once can't undo each other.
//   studio-scripts:<studio>  (site_settings) the list, newest first. One list for all of a host's studios.
//   studio_text_versions     text that was replaced or deleted: the last 10 of each, for 30 days, so it can come back.
import crypto from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import type { Sql, TransactionSql } from "postgres";
import { db, inTransaction, schemaIsReady } from "./storage.js";
import { mergeOldList, keepsMost, type Script } from "../shared/studioText.js";

export const MAX_TEXT = 60_000;
const MAX = 50, KEEP = 10, KEEP_MS = 30 * 86400_000;
export const COPY = "Replaced notes";
type Q = Pick<typeof db, "execute">;
const rowsOf = <T,>(r: unknown): T[] => ((r as { rows?: T[] }).rows ?? (r as T[])) as T[];

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  return (ready ??= (async () => {
    await schemaIsReady();
    await db.execute(sql`CREATE TABLE IF NOT EXISTS studio_text_versions (
      id BIGSERIAL PRIMARY KEY, studio_id INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '', text TEXT NOT NULL, at TEXT NOT NULL, saved_at TEXT NOT NULL, gone BOOLEAN NOT NULL DEFAULT false)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS studio_text_versions_ref ON studio_text_versions (studio_id, kind, ref, id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS studio_text_versions_saved ON studio_text_versions (saved_at)`);
    await db.execute(sql`ALTER TABLE studio_text_versions ENABLE ROW LEVEL SECURITY`);
  })().catch((e) => { ready = null; throw e; }));
}

/** The reason only: the whole message lists what was being saved, and that's their words. */
const warn = (e: unknown) => console.error("[studio notes] couldn't keep an older copy:", String(((e as { cause?: Error })?.cause ?? (e as Error))?.message ?? e).split("\n")[0].slice(0, 200));
/**
 * What was just typed matters most, live on air above all. A part that fails or is slow is undone on its own (the
 * driver's own savepoint: an error in the outer transaction would fail all of it, even one we catch), and the save goes on.
 */
export async function bestEffort<T>(q: Q, fn: (q: Q) => Promise<T>): Promise<T | undefined> {
  try {
    const client = (q as unknown as { $client: TransactionSql & { options: unknown } }).$client;
    return (await client.savepoint(async (part) => {
      const own = drizzle(Object.assign(part, { options: client.options }) as unknown as Sql) as unknown as Q; // drizzle reads the settings, which a savepoint's client lacks
      await own.execute(sql`select set_config('lock_timeout', '1500ms', true), set_config('statement_timeout', '2500ms', true)`);
      const r = await fn(own);
      await own.execute(sql`SET LOCAL lock_timeout TO DEFAULT`);
      await own.execute(sql`SET LOCAL statement_timeout TO DEFAULT`);
      return r;
    })) as T;
  } catch (e) {
    warn(e);
    return undefined;
  }
}

/**
 * One change at a time to a studio's notes and scripts. Inside, only `q` may be used, never `storage`. With the table of
 * older versions missing, or slow to make, the save still goes through.
 */
export async function oneAtATime<T>(studioId: number, fn: (q: Q) => Promise<T>): Promise<T> {
  await schemaIsReady();
  await Promise.race([ensure().catch(warn), new Promise<void>((r) => { setTimeout(r, 2000).unref(); })]);
  return inTransaction(async (tx) => {
    const q = tx as unknown as Q;
    await q.execute(sql`SELECT pg_advisory_xact_lock(48233, ${studioId})`);
    return fn(q);
  });
}
export const getIn = async (q: Q, key: string): Promise<string | null> => rowsOf<{ value: string }>(await q.execute(sql`select value from site_settings where key = ${key}`))[0]?.value ?? null;
export const setIn = async (q: Q, key: string, value: string): Promise<void> => { await q.execute(sql`insert into site_settings (key, value) values (${key}, ${value}) on conflict (key) do update set value = excluded.value`); };

/** Now, and always later than `after`, so "changed since you saw it" can go by the time alone. */
export const later = (after = ""): string => { const n = new Date().toISOString(); return n > after ? n : new Date(Date.parse(after) + 1).toISOString(); };

export type Version = { text: string; name: string; at: string; savedAt: string; gone: boolean };
/** Keeps text that's about to be replaced or deleted. What's over 30 days old goes, for every studio. Never stops the save. */
export async function keepVersion(q: Q, studioId: number, kind: "notes" | "script", ref: string, v: { text: string; name?: string; at: string }, gone = false): Promise<void> {
  await bestEffort(q, (own) => insertVersion(own, studioId, kind, ref, v, gone));
}
async function insertVersion(q: Q, studioId: number, kind: string, ref: string, v: { text: string; name?: string; at: string }, gone: boolean): Promise<void> {
  const now = new Date();
  if (v.text.trim() || gone) {
    await q.execute(sql`insert into studio_text_versions (studio_id, kind, ref, name, text, at, saved_at, gone) values (${studioId}, ${kind}, ${ref}, ${v.name ?? ""}, ${v.text}, ${v.at}, ${now.toISOString()}, ${gone})`);
    await q.execute(sql`delete from studio_text_versions where studio_id = ${studioId} and kind = ${kind} and ref = ${ref} and id not in (select id from studio_text_versions where studio_id = ${studioId} and kind = ${kind} and ref = ${ref} order by id desc limit ${KEEP})`);
  }
  await q.execute(sql`delete from studio_text_versions where saved_at < ${new Date(now.getTime() - KEEP_MS).toISOString()}`);
}
export async function versionsOf(studioId: number, kind: "notes" | "script", ref: string, q: Q = db): Promise<Version[]> {
  if (q === db) await ensure();
  const since = new Date(Date.now() - KEEP_MS).toISOString();
  return rowsOf<{ text: string; name: string; at: string; saved_at: string; gone: boolean }>(await q.execute(sql`select text, name, at, saved_at, gone from studio_text_versions where studio_id = ${studioId} and kind = ${kind} and ref = ${ref} and saved_at >= ${since} order by id desc limit ${KEEP}`))
    .map((r) => ({ text: r.text, name: r.name, at: r.at, savedAt: r.saved_at, gone: r.gone }));
}
/** The host deleted that saved studio: its older notes go with it. */
export async function dropVersions(studioId: number, ref: string): Promise<void> {
  await ensure().then(() => db.execute(sql`delete from studio_text_versions where studio_id = ${studioId} and kind = 'notes' and ref = ${ref}`)).catch(warn);
}

const key = (studioId: number) => `studio-scripts:${studioId}`;
const listIn = async (q: Q, studioId: number): Promise<Script[]> => { try { const v = JSON.parse((await getIn(q, key(studioId))) ?? "[]"); return Array.isArray(v) ? (v as Script[]) : []; } catch { return []; } };
const put = (q: Q, studioId: number, list: Script[]) => setIn(q, key(studioId), JSON.stringify(list));

const ZONE = "America/New_York";
/** "Dec 23, 2:05 PM", on the clock of whoever saved. */
export function stamp(tz: unknown, at = new Date()): string {
  const f = (timeZone: string) => at.toLocaleString("en-US", { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).replace(/\u202f/g, " ");
  try { return f(typeof tz === "string" && tz ? tz : ZONE); } catch { return f(ZONE); }
}
const freeName = (list: Script[], name: string) => { let n = name; for (let i = 2; list.some((x) => x.name === n); i++) n = `${name} (${i})`; return n; };

/**
 * Text another window is about to go over becomes a saved script, so it's in the menu, not lost. Already one of theirs:
 * that one is it. Two windows typing in turns fill in the copy made a few minutes ago instead of making one each time.
 */
export async function keepAsScript(q: Q, studioId: number, text: string, name: string, tz: unknown, not = ""): Promise<Script> {
  const list = await listIn(q, studioId);
  const same = list.find((x) => x.text === text && x.id !== not);
  if (same) return same;
  const recent = list.find((x) => x.id.startsWith("copy-") && x.name.startsWith(name) && Date.now() - Date.parse(x.at) < 10 * 60_000 && keepsMost(x.text, text));
  if (recent) {
    await keepVersion(q, studioId, "script", recent.id, recent);
    const next = { ...recent, text, at: later(recent.at) };
    await put(q, studioId, list.map((x) => (x.id === recent.id ? next : x)));
    return next;
  }
  const made: Script = { id: `copy-${crypto.randomBytes(5).toString("hex")}`, name: freeName(list, `${name}, ${stamp(tz)}`), text, at: later() };
  // Over the limit too: nobody asked for this one, and dropping it is the very thing it's for.
  await put(q, studioId, [made, ...list]);
  return made;
}

const cleanName = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || "Untitled script";
export const goodId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,40}$/.test(v);
export const TOO_LONG = "That script is too long to save. Make it a little shorter.";
export const TOO_MANY = `You can keep up to ${MAX} scripts. Delete one to save another.`;
export type Saved = { scripts: Script[] } | { error: string };

/**
 * Saves one script by its id: a new one, or a change to one. `seen` is when it was last changed as that window knew it.
 * Changed somewhere else since: that text is kept as a script of its own. Deleted somewhere else: it's back, as typed.
 */
export function saveScript(studioId: number, x: { id: string; name: unknown; text: string; seen?: unknown }, tz: unknown): Promise<Saved> {
  return oneAtATime(studioId, async (q) => {
    if (x.text.length > MAX_TEXT) return { error: TOO_LONG };
    let list = await listIn(q, studioId);
    const old = list.find((y) => y.id === x.id);
    if (!old && list.filter((y) => !y.id.startsWith("copy-")).length >= MAX) return { error: TOO_MANY };
    if (old && old.text !== x.text) {
      await keepVersion(q, studioId, "script", old.id, old);
      if (x.seen !== old.at && !x.text.includes(old.text)) {
        await keepAsScript(q, studioId, old.text, `${old.name.slice(0, 40)}, other window`, tz, old.id); // its own row changes below
        list = await listIn(q, studioId);
      }
    }
    const next: Script = { id: x.id, name: cleanName(x.name ?? old?.name), text: x.text, at: later(old?.at) };
    list = old ? list.map((y) => (y.id === x.id ? next : y)) : [next, ...list];
    await put(q, studioId, list);
    return { scripts: list };
  });
}

/** Deletes one script, by its id. Its text is kept for 30 days, out of sight. */
export function deleteScript(studioId: number, id: string): Promise<Saved> {
  return oneAtATime(studioId, async (q) => {
    const list = await listIn(q, studioId);
    const old = list.find((x) => x.id === id);
    if (!old) return { scripts: list };
    await keepVersion(q, studioId, "script", id, old, true);
    const next = list.filter((x) => x.id !== id);
    await put(q, studioId, next);
    return { scripts: next };
  });
}

/** What a host deleted in the last 30 days, newest first: enough to tell them apart, never the whole text. */
export async function deletedScripts(studioId: number): Promise<{ id: string; name: string; starts: string; characters: number; deletedAt: string }[]> {
  await ensure();
  const since = new Date(Date.now() - KEEP_MS).toISOString(), here = new Set((await listIn(db, studioId)).map((x) => x.id));
  const rows = rowsOf<{ ref: string; name: string; text: string; saved_at: string }>(await db.execute(sql`select distinct on (ref) ref, name, text, saved_at from studio_text_versions where studio_id = ${studioId} and kind = 'script' and gone and saved_at >= ${since} order by ref, id desc`));
  return rows.filter((r) => !here.has(r.ref)).sort((a, b) => (a.saved_at < b.saved_at ? 1 : -1))
    .map((r) => ({ id: r.ref, name: r.name, starts: r.text.replace(/\s+/g, " ").trim().slice(0, 80), characters: r.text.length, deletedAt: r.saved_at }));
}

/** Puts a deleted script back at the top of their list, as it was. Nothing already there changes. null: no copy of it is left. */
export function restoreScript(studioId: number, id: string): Promise<{ name: string; already: boolean } | null> {
  return oneAtATime(studioId, async (q) => {
    const list = await listIn(q, studioId), there = list.find((x) => x.id === id);
    if (there) return { name: there.name, already: true };
    const since = new Date(Date.now() - KEEP_MS).toISOString();
    const [v] = rowsOf<{ name: string; text: string }>(await q.execute(sql`select name, text from studio_text_versions where studio_id = ${studioId} and kind = 'script' and ref = ${id} and gone and saved_at >= ${since} order by id desc limit 1`));
    if (!v) return null;
    const name = freeName(list, v.name || "Untitled script");
    await put(q, studioId, [{ id, name, text: v.text, at: later() }, ...list]); // over 50 too: they asked for it back
    return { name, already: false };
  });
}

/** The whole list from a window opened before this: it adds and changes, never removes (mergeOldList). null: not a list. */
export async function saveOldList(studioId: number, raw: unknown): Promise<Saved | null> {
  if (!Array.isArray(raw) || raw.length > 500) return null;
  const sent = raw.filter((x) => x && goodId(x.id) && typeof x.text === "string").map((x): Script => ({ id: x.id, name: cleanName(x.name), text: x.text, at: typeof x.at === "string" && !Number.isNaN(Date.parse(x.at)) ? new Date(x.at).toISOString() : "" }));
  if (sent.length !== raw.length) return null;
  return oneAtATime(studioId, async (q) => {
    const list = await listIn(q, studioId);
    const gone: Record<string, string> = {};
    const dead = await bestEffort(q, async (own) => rowsOf<{ ref: string; saved_at: string }>(await own.execute(sql`select ref, max(saved_at) saved_at from studio_text_versions where studio_id = ${studioId} and kind = 'script' and gone group by ref`)));
    for (const r of dead ?? []) gone[r.ref] = r.saved_at;
    const m = mergeOldList(list, sent, gone);
    if ([...m.changed.map((c) => c.after), ...m.list.slice(0, m.added)].some((x) => x.text.length > MAX_TEXT)) return { error: TOO_LONG };
    if (m.added && m.list.filter((x) => !x.id.startsWith("copy-")).length > MAX) return { error: TOO_MANY };
    for (const c of m.changed) await keepVersion(q, studioId, "script", c.before.id, c.before);
    if (m.added || m.changed.length) await put(q, studioId, m.list.map((x) => (x.at ? x : { ...x, at: later() })));
    return { scripts: await listIn(q, studioId) };
  });
}
