/**
 * Keeping a clip's picture with its sound (Andrew, 23 Dec: "The video he has loaded starts, but the audio and video are out
 * of sync. If he pauses and starts it again, they come in sync"). On the host's page they're two players of one file (the
 * sound goes to everybody in the room, the picture is the stage's), and each loads and stalls on its own. The picture
 * follows the sound: it waits for it, then keeps to it.
 */
export type Follow = { do: "hold" } | { do: "play"; rate: number; to?: number };

/** Longest the picture waits for the sound: after this it plays on, and the sound joins it where it is. */
export const HOLD_MAX_MS = 3000;

export function follow(sound: { at: number; going: boolean }, picture: number, len: number, heldMs: number, sinceSeekMs: number): Follow {
  if (!sound.going) return heldMs < HOLD_MAX_MS ? { do: "hold" } : { do: "play", rate: 1 };
  let d = sound.at - picture; // above 0: the picture is behind
  // A looping clip: one has started again and the other hasn't yet.
  if (Number.isFinite(len) && len > 0) { if (d > len / 2) d -= len; else if (d < -len / 2) d += len; }
  const off = Math.abs(d);
  if (off < 0.04) return { do: "play", rate: 1 };
  // Far off: go there, now and then (each jump takes a moment to load). Close: a little faster or slower, which nobody sees.
  if (off > 0.4 && sinceSeekMs > 1500) return { do: "play", rate: 1, to: sound.at };
  return { do: "play", rate: 1 + Math.max(-0.15, Math.min(0.15, d)) };
}
