// The studio's Notes, which are also the teleprompter's script, one set per saved studio (Andrew via PM, 23 Dec: notes
// were shared by every studio, so writing one show's script replaced another's). A host has one room and many saved
// studios (studioSetups.ts), so each saved studio keeps its own under its setup id.
//   studio-notes:<studio>:<setup>  that studio's own notes.
//   studio-notes:<studio>:-        written while no saved studio was open (the moment before the room gets its row).
//   studio-notes:<studio>          the one shared set from before. Read, never written again: a studio with none of its own
//                                  opens with these, so nobody's notes went missing. A new studio starts with its own, empty.
// Owner and co-host only, plain text, never sent to guests or the recording.
// Two windows can be open on one studio (23 Dec: a script was lost that way). Each save says which text its window last
// had (`base`) and which window it is (`win`). When it goes over text that window never saw, the other text is kept as a
// saved script, and the window is told. Older versions are kept too: the last 10, for 30 days (studioScripts.ts).
import { storage } from "./storage.js";
import { keepsMost } from "../shared/studioText.js";
import { bestEffort, COPY, dropVersions, getIn, keepAsScript, keepVersion, later, oneAtATime, setIn, versionsOf } from "./studioScripts.js";

export type Notes = { text: string; at: string };
/** `by`, `n`: the window that saved it, and its count of saves, so one that arrives late never goes over a newer one. */
type Stored = Notes & { by?: string; n?: number };
export type SaveInfo = { base?: string; win?: string; n?: number; tz?: string; keep?: boolean };
const LOOSE = "-";
const sharedKey = (studioId: number) => `studio-notes:${studioId}`;
const ownKey = (studioId: number, setup: string) => `studio-notes:${studioId}:${setup || LOOSE}`;

function parse(raw: string | null | undefined): Stored | null {
  if (!raw) return null;
  try { const v = JSON.parse(raw); return typeof v?.text === "string" ? { text: v.text, at: typeof v.at === "string" ? v.at : "", ...(typeof v.by === "string" ? { by: v.by, n: Number(v.n) || 0 } : {}) } : null; } catch { return null; }
}
const read = async (key: string) => parse(await storage.getSetting(key));
const write = (studioId: number, setup: string, n: Stored) => storage.setSetting(ownKey(studioId, setup), JSON.stringify(n));

/** A studio's notes: its own, else the shared ones from before. `setup` "" is a room with no saved studio open. */
export async function notesOf(studioId: number, setup: string): Promise<Notes> {
  const n = (await read(ownKey(studioId, setup))) ?? (await read(sharedKey(studioId)));
  return { text: n?.text ?? "", at: n?.at ?? "" };
}

/**
 * Where a save belongs, so a tab left open on one studio can't write over another's. `asked` is the studio the tab was
 * showing: undefined from a page loaded before 23 Dec, "" when none was open yet. A studio deleted while they were in it
 * is still the room they're in, so its notes carry on as the room's own. null: deleted, and the room is in another one.
 */
export function saveTarget(asked: string | undefined, active: string, ids: string[], activeHasOwn: boolean): string | null {
  if (asked === undefined) return active;
  if (asked === "") return active && !activeHasOwn ? active : "";
  return ids.includes(asked) ? asked : active ? null : "";
}

/** The other text a save went over, now a saved script. */
export type Replaced = { name: string; text: string };

/**
 * Saves the notes. A window from before 23 Dec says nothing about itself (`info` empty), so what it goes over is kept
 * when another window wrote it, or when most of it goes. `keep`: put this text in, and keep what's there as a script.
 */
export async function saveNotes(studioId: number, asked: string | undefined, active: string, ids: string[], text: string, info: SaveInfo = {}): Promise<(Notes & { setup: string; replaced?: Replaced }) | null> {
  return oneAtATime(studioId, async (q) => {
    const own = async (setup: string) => parse(await getIn(q, ownKey(studioId, setup)));
    const to = saveTarget(asked, active, ids, !!active && !!(await own(active)));
    if (to === null) return null;
    const mineNow = await own(to), cur = mineNow ?? parse(await getIn(q, sharedKey(studioId)));
    const mine = !!info.win && cur?.by === info.win;
    // One of this window's own, overtaken on the way.
    if (cur && mine && info.n !== undefined && info.n < (cur.n ?? 0)) return { text: cur.text, at: cur.at, setup: to };
    if (cur && cur.text === text) {
      if (!mineNow) await setIn(q, ownKey(studioId, to), JSON.stringify(cur));
      return { text, at: cur.at, setup: to };
    }
    let replaced: Replaced | undefined;
    if (cur?.text.trim()) {
      const most = keepsMost(cur.text, text);
      const unseen = !mine && (info.base === undefined ? !!cur.by || !most : info.base !== cur.at);
      if (info.keep || (unseen && !text.includes(cur.text))) {
        const s = await bestEffort(q, (own) => keepAsScript(own, studioId, cur.text, COPY, info.tz));
        if (s) replaced = { name: s.name, text: cur.text };
      }
      // Not on every pause in typing: when it was somebody else's or most of it goes, else once in a while.
      const last = (await bestEffort(q, (own) => versionsOf(studioId, "notes", to, own)))?.[0];
      if (replaced || unseen || !most || !last || Date.now() - Date.parse(last.savedAt) > 5 * 60_000) await keepVersion(q, studioId, "notes", to, cur);
    }
    const n: Stored = { text, at: later(cur?.at), ...(info.win ? { by: info.win, n: info.n ?? 0 } : {}) };
    await setIn(q, ownKey(studioId, to), JSON.stringify(n));
    return { text, at: n.at, setup: to, ...(replaced ? { replaced } : {}) };
  });
}

/** A new studio starts with empty notes of its own. */
export const startNotes = (studioId: number, setup: string) => write(studioId, setup, { text: "", at: new Date().toISOString() });

/** The same inside a change of the caller's own (a guest's studio is made with its empty notes, or not at all). */
export const startNotesIn = (q: Parameters<typeof setIn>[0], studioId: number, setup: string) => setIn(q, ownKey(studioId, setup), JSON.stringify({ text: "", at: new Date().toISOString() }));

/** A copy carries its notes. Notes the other studio already has are left alone. */
export async function copyNotes(studioId: number, from: string, to: string): Promise<void> {
  if (from === to || (await read(ownKey(studioId, to)))?.text.trim()) return;
  await write(studioId, to, await notesOf(studioId, from));
}

/** The room just got its saved studio: what was typed in the moment before goes with it. */
export async function adoptNotes(studioId: number, setup: string): Promise<void> {
  const loose = await read(ownKey(studioId, ""));
  if (!loose) return;
  if (!(await read(ownKey(studioId, setup)))) await write(studioId, setup, loose);
  await storage.setSetting(ownKey(studioId, ""), "");
}

/**
 * The host deleted the studio: its own notes go too. The shared ones stay for the others. Deleted while the room is in
 * it (`open`), what's on the teleprompter must not change under them: the room keeps those notes.
 */
export async function dropNotes(studioId: number, setup: string, open: boolean): Promise<void> {
  if (open) await write(studioId, "", await notesOf(studioId, setup));
  await storage.setSetting(ownKey(studioId, setup), "");
  await dropVersions(studioId, setup);
}
