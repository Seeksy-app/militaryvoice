/**
 * The editor's work in progress, kept on this device as well as on the recording (23 Dec 2026).
 *
 * The server keeps one draft per recording and the page keeps the recordings list it first loaded, so reopening an
 * episode showed an older draft, and looking at Original wrote an empty one over the edits made on Clean. This copy is
 * written the moment something changes, one per version, and the newer of the two is what opens.
 */
export type DraftSource = "clean" | "original";
type Kept = { source: DraftSource; at?: string; trimStart?: number; trimEnd?: number; cuts?: unknown[]; music?: unknown[] };
type Store = Pick<Storage, "getItem" | "setItem">;

const KEY = "mv_edit_drafts";
const MOST = 40;
const disk = (): Store | null => { try { return window.localStorage; } catch { return null; } };
const readAll = (s: Store | null): Record<string, Kept> => { try { const v = JSON.parse(s?.getItem(KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
const when = (d: Kept | null | undefined) => Date.parse(d?.at ?? "") || 0;
const fromServer = (json: string | undefined): Kept | null => { try { const d = json ? (JSON.parse(json) as Kept) : null; return d && typeof d === "object" ? d : null; } catch { return null; } };

/** Written at once, before the server has it. */
export function keepDraft<T extends { source: DraftSource }>(id: number, body: T, now = new Date().toISOString(), store = disk()): void {
  const all = readAll(store);
  all[`${id}:${body.source}`] = { ...body, at: now };
  const newest = Object.entries(all).sort((a, b) => when(b[1]) - when(a[1])).slice(0, MOST);
  try { store?.setItem(KEY, JSON.stringify(Object.fromEntries(newest))); } catch { /* private mode, or full: the server has it */ }
}

/** The newest draft of this version of the episode, from the recording or from this device. */
export function newestDraft<T>(id: number, source: DraftSource, server: string | undefined, store = disk()): T | null {
  const s = fromServer(server);
  const theirs = s?.source === source ? s : null;
  const here = readAll(store)[`${id}:${source}`] ?? null;
  return ((when(here) > when(theirs) ? here : theirs ?? here) as T | null) ?? null;
}

/** Which version they were last cutting, so it opens on that one. A draft with nothing in it doesn't count. */
export function lastEdited(id: number, server: string | undefined, store = disk()): DraftSource {
  const holds = (d: Kept | null) => !!d && !!(d.trimStart || d.trimEnd || d.cuts?.length || d.music?.length);
  const clean = newestDraft<Kept>(id, "clean", server, store), original = newestDraft<Kept>(id, "original", server, store);
  return holds(original) && (!holds(clean) || when(original) > when(clean)) ? "original" : "clean";
}
