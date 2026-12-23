/**
 * Which show did you mean? (23 Dec 2026.) A voiced intro and outro were put on seven episodes of the wrong show, because
 * the request named only episode ids. So the request must also name the show's id, and an episode of any other show is
 * refused before anything is written. The answer always says which show the episode is really on.
 */
export type GuardShow = { id: number; title: string };

/** null when the show asked for is the episode's own show; else the refusal to send. */
export function wrongShow(asked: unknown, show: GuardShow | undefined): null | { status: number; body: { message: string; show?: GuardShow } } {
  if (!show) return { status: 404, body: { message: "That episode's show couldn't be found." } };
  const real = { id: show.id, title: show.title };
  // A number, or the same number as text. Nothing else counts: no blank, true, list or "3abc".
  const n = typeof asked === "number" ? asked : typeof asked === "string" && /^\d+$/.test(asked) ? Number(asked) : NaN;
  if (!Number.isSafeInteger(n) || n <= 0) return { status: 400, body: { message: `Say which show you mean (showId). This episode is on "${show.title}" (show ${show.id}).`, show: real } };
  if (n !== show.id) return { status: 409, body: { message: `Wrong show: this episode is on "${show.title}" (show ${show.id}), not show ${n}. Nothing was changed.`, show: real } };
  return null;
}

/**
 * Whether the file we made is what the episode plays now. Told by when it was put in place, not by the status: a second copy
 * of the same job once marked a finished one "failed" (episode 318, 23 Dec), and it must still be undoable, and never made twice.
 */
export const madeFileInPlace = (s: { prev?: unknown; doneAt?: string; restoredAt?: string } | null | undefined) => !!s?.prev && !!s.doneAt && !s.restoredAt;
