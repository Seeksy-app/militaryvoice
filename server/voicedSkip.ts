/**
 * Where an episode starts when our voiced intro takes the place of its opening theme music (Andrew, 23 Dec 2026: "use our
 * intro instead of the theme music"). In seconds; 0 keeps the whole episode.
 */
export const SKIP_MAX = 90;

/** The start time asked for (0 when none), or why it can't be used. */
export function readSkip(asked: unknown, mime: string): number | string {
  if (asked === undefined || asked === null || asked === 0) return 0;
  if (typeof asked !== "number" || !Number.isFinite(asked) || asked < 0 || asked > SKIP_MAX) return `skipSec is the second the episode starts at: a number from 0 to ${SKIP_MAX}.`;
  if (/^video\//i.test(mime)) return "A video episode can't have its opening left out. Only audio episodes can.";
  return Math.round(asked * 100) / 100;
}

/** True when the worker's file wasn't cut at the start time asked for. */
export const skipMismatch = (asked: number | undefined, done: unknown): boolean => Math.abs((asked ?? 0) - (Number(done) || 0)) > 0.01;
