/** Made no clips because nobody could be heard, and what to do next. */
export const NOBODY_HEARD = "We couldn't hear anyone talking, so there are no clips. Check your mic, then record again. You can still use this video: press Edit in your Library.";
/** Somebody may well be talking; the words couldn't be read this time. */
export const WORDS_NOT_READ = "We couldn't read the words this time, so there are no clips yet. Press Try again. If it happens again, press Ask Alex and tell us which recording.";

/**
 * Why Pōstify stopped, as the podcaster reads it. The clip maker's own reason names the engines it tried ("Scribe: no words |
 * Deepgram: no words | whisper: …"): that stays on the recording for Admin and in the worker's log, never on their screen
 * (PM, 24 Dec 2026). Anything else reads as it did.
 */
export function plainClipError(raw: string | null | undefined): string {
  const e = String(raw ?? "").trim();
  if (!e) return "Something went wrong.";
  if (!/^Couldn't transcribe the speech\b/i.test(e)) return e;
  const heard = ["Scribe", "Deepgram"].map((n) => new RegExp(`\\b${n}: ([^|]*)`).exec(e)?.[1].trim()).filter((x): x is string => !!x);
  return heard.length > 0 && heard.every((x) => x === "no words") ? NOBODY_HEARD : WORDS_NOT_READ;
}
