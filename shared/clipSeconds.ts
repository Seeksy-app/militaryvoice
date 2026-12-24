// A clip is kept in whole seconds, rounded outward. The worker cuts to the hundredth, so whoever looks a clip up by its times rounds
// them the same way (24 Dec 2026: a recording of two minutes or less became one clip to 72.03 s, kept as 73, and never got a thumbnail).
export const fromSec = (n: number) => Math.floor(n);
export const toSec = (n: number) => Math.ceil(n);

/** The clip these times were saved as. Two of the very same seconds: the newest, which is the one that was just made. */
export function clipAt<T extends { id: number; startSec: number; endSec: number }>(clips: T[], start: unknown, end: unknown): T | undefined {
  if (typeof start !== "number" || typeof end !== "number" || !Number.isFinite(start) || !Number.isFinite(end)) return undefined;
  const same = clips.filter((c) => c.startSec === fromSec(start) && c.endSec === toSec(end));
  return same.reduce<T | undefined>((a, c) => (!a || c.id > a.id ? c : a), undefined);
}
