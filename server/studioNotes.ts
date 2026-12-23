// The studio's Notes, which are also the teleprompter's script, one set per saved studio (Andrew via PM, 23 Dec: notes
// were shared by every studio, so writing one show's script replaced another's). A host has one room and many saved
// studios (studioSetups.ts), so each saved studio keeps its own under its setup id.
//   studio-notes:<studio>:<setup>  that studio's own notes.
//   studio-notes:<studio>:-        written while no saved studio was open (the moment before the room gets its row).
//   studio-notes:<studio>          the one shared set from before. Read, never written again: a studio with none of its own
//                                  opens with these, so nobody's notes went missing. A new studio starts with its own, empty.
// Owner and co-host only, plain text, never sent to guests or the recording.
import { storage } from "./storage.js";

export type Notes = { text: string; at: string };
const LOOSE = "-";
const sharedKey = (studioId: number) => `studio-notes:${studioId}`;
const ownKey = (studioId: number, setup: string) => `studio-notes:${studioId}:${setup || LOOSE}`;

async function read(key: string): Promise<Notes | null> {
  const raw = await storage.getSetting(key);
  if (!raw) return null;
  try { const v = JSON.parse(raw); return typeof v?.text === "string" ? { text: v.text, at: typeof v.at === "string" ? v.at : "" } : null; } catch { return null; }
}
const write = (studioId: number, setup: string, n: Notes) => storage.setSetting(ownKey(studioId, setup), JSON.stringify(n));

/** A studio's notes: its own, else the shared ones from before. `setup` "" is a room with no saved studio open. */
export async function notesOf(studioId: number, setup: string): Promise<Notes> {
  return (await read(ownKey(studioId, setup))) ?? (await read(sharedKey(studioId))) ?? { text: "", at: "" };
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

export async function saveNotes(studioId: number, asked: string | undefined, active: string, ids: string[], text: string): Promise<(Notes & { setup: string }) | null> {
  const to = saveTarget(asked, active, ids, !!active && !!(await read(ownKey(studioId, active))));
  if (to === null) return null;
  const n = { text, at: new Date().toISOString() };
  await write(studioId, to, n);
  return { ...n, setup: to };
}

/** A new studio starts with empty notes of its own. */
export const startNotes = (studioId: number, setup: string) => write(studioId, setup, { text: "", at: new Date().toISOString() });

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
}
