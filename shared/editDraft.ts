// The Pōstify editor's saved work in progress (PUT /api/host/recordings/:id/edit-draft): what a saved intro or outro may be.
// Found 22 Dec 2026: the route kept only an uploaded video or a guest card (a key under show-assets/) and turned the show's
// own voiced intro and outro (key "voiced") and a hand-made show's "Same as last episode" (key "hand") into null. The editor
// fills those two by itself when a new episode opens and saves a moment later, so the saved draft always said "no intro, no
// outro", and the next time the episode opened the draft won over the fill: the ends were gone. Keep them, and an empty end
// then means what it says: it was taken off, and it stays off.
export const VOICED_KEY = "voiced";
export const HAND_KEY = "hand";

export type DraftBookend = { key: string; name: string; dur?: number };

const num = (v: unknown) => Math.max(0, Number(v) || 0);

/**
 * One end of the saved draft, or null. An uploaded video or a guest card (a key under show-assets/) always; the show's
 * voiced one only while Intro & outro is on in its settings (`voicedOn`), so turning it off doesn't leave a chip behind
 * that the worker can't make; a hand-made show's "Same as last episode" as it came.
 */
export function cleanDraftBookend(v: unknown, voicedOn: boolean): DraftBookend | null {
  const b = v as { key?: unknown; name?: unknown; dur?: unknown } | null | undefined;
  if (!b || typeof b.key !== "string") return null;
  const name = String(b.name ?? "").slice(0, 120);
  const dur = num(b.dur) || undefined;
  if (/^show-assets\/[\w.-]+$/.test(b.key)) return { key: b.key, name, dur };
  if (b.key === VOICED_KEY) return voicedOn ? { key: VOICED_KEY, name, dur } : null;
  if (b.key === HAND_KEY) return { key: HAND_KEY, name, dur };
  return null;
}
