// Where a clean episode has got to, so one that's cut off is made again or ends as failed, never "running" for good
// (recording 567, 21 Dec 2026: the worker restarted part-way and nothing said so).
//
//   since  when this run first started, kept through every retry: what "stuck over 45 minutes" counts from
//   tries  how many times it has been started; a second stall is the last (PM, 21 Dec: one long episode mustn't keep restarting the worker)
//   at     the last word from the worker, which reports every minute while it has one in hand
import type { CleanResult } from "../shared/schema.js";

export const MAX_TRIES = 2;
/** No word for this long means the worker died with it in hand. */
export const QUIET_MIN = 15;
export const GAVE_UP = "It was cut off twice, so we stopped trying.";

export type CleanState = Omit<CleanResult, "status"> & { status: CleanResult["status"] | "queued" };

export function parseClean(json: string | null | undefined): CleanState | null {
  try { return json ? (JSON.parse(json) as CleanState) : null; } catch { return null; }
}

const inFlight = (p: CleanState | null): p is CleanState => Boolean(p?.since) && (p!.status === "running" || p!.status === "queued");

/** A report from the worker (`start`: the first of a try), on top of what we knew. */
export function afterReport(prev: CleanState | null, said: CleanResult, start: boolean, now = new Date().toISOString()): CleanState {
  const known = Object.fromEntries(Object.entries(said).filter(([, v]) => v !== undefined)) as unknown as CleanResult;
  if (said.status === "done") return { ...known, at: now };
  if (!inFlight(prev)) return { ...known, at: now, ...(start && said.status === "running" ? { since: now, tries: 1 } : {}) };
  const { since, tries, pct: _pct, error: _error, ...kept } = prev;
  // Failed: the run is over, but clean audio that's already up stays theirs to download.
  if (said.status === "failed") return { ...kept, ...known, at: now };
  return { ...kept, ...known, at: now, since, tries: (tries ?? 0) + (start ? 1 : 0) };
}

/** Cut off with it in hand. `counted`: it stalled; a restart for new code isn't the episode's fault. Null: nothing to change. */
export function afterStop(prev: CleanState | null, counted: boolean, now = new Date().toISOString()): CleanState | null {
  if (!prev || prev.status !== "running") return null;
  const tries = Math.max(0, (prev.tries ?? 1) - (counted ? 0 : 1));
  if (tries >= MAX_TRIES) return gaveUp(prev, now);
  const { pct: _pct, ...kept } = prev;
  return { ...kept, status: "queued", at: now, since: prev.since ?? now, tries };
}

export function gaveUp(prev: CleanState, now = new Date().toISOString()): CleanState {
  const { since: _since, tries: _tries, pct: _pct, ...kept } = prev;
  return { ...kept, status: "failed", error: GAVE_UP, at: now };
}

/** A job nobody is working on any more: claimed again, or failed when it has been cut off too often. */
export function afterClaim(prev: CleanState, now = new Date().toISOString()): CleanState {
  return prev.status === "running" && (prev.tries ?? 0) >= MAX_TRIES ? gaveUp(prev, now) : { ...prev, status: "running", at: now };
}
