// Pure, and the site reads with it too (server/clipWords.ts), so it's tested on its own (script/savedWords.test.ts).
type Word = { text: string; start: number; end: number };

/**
 * A clip's words as they were heard the first time, kept for when it's made again (Andrew's yes, 24 Dec 2026): two listens to the same
 * seconds don't always hear the same words, so a new title could change the captions. In the seconds of the file the clip is cut from,
 * so they still fit after a trim. As heard: corrections go on top each time, and one taken back is really gone.
 */
export type Saved = { from: number; to: number; words: [text: string, start: number, end: number][] };
const NEAR = 0.05;
/** What we kept, or what was sent to be kept; null when it isn't words. */
export function savedOf(v: unknown): Saved | null {
  const s = (v ?? {}) as Partial<Saved>, num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 200_000;
  if (!num(s.from) || !num(s.to) || s.to <= s.from || !Array.isArray(s.words) || !s.words.length || s.words.length > 4000) return null;
  if (!s.words.every((w) => Array.isArray(w) && typeof w[0] === "string" && w[0].trim() !== "" && w[0].length <= 80 && num(w[1]) && num(w[2]) && w[2] >= w[1])) return null;
  const r = (n: number) => Math.round(n * 1000) / 1000;
  return { from: r(s.from), to: r(s.to), words: s.words.map((w) => [w[0], r(w[1]), r(w[2])]) };
}
/** Words timed from the clip's start, to keep. */
export const toSave = (words: Word[], from: number, to: number): Saved | null => savedOf({ from, to, words: words.map((w) => [w.text, w.start + from, w.end + from]) });
/** The words of these seconds, timed from their start, when we have all of them. Null: listen. */
export function wordsIn(s: Saved | null, from: number, to: number): Word[] | null {
  if (!s || s.from > from + NEAR || s.to < to - NEAR) return null;
  const out = s.words.filter(([, a, b]) => b > from && a < to).map(([text, a, b]) => ({ text, start: Math.max(0, a - from), end: Math.min(to, b) - from }));
  return out.length ? out : null;
}
/**
 * A clip made longer: what we had stays word for word, and only the new seconds come from this listen. A word at the old edge may have
 * been cut through, so that one is heard again. heard: timed from the clip's start.
 */
export function joinWords(s: Saved | null, heard: Word[], from: number, to: number): Word[] {
  if (!s || !heard.length || s.to <= from || s.from >= to) return heard;
  const left = from < s.from - NEAR, right = to > s.to + NEAR, edge = 0.15;
  const had = s.words.filter(([, a, b]) => b > from && a < to && (!left || a >= s.from + edge) && (!right || b <= s.to - edge)).map(([text, a, b]) => ({ text, start: Math.max(0, a - from), end: Math.min(to, b) - from }));
  if (!had.length) return heard;
  const a = had[0].start, b = had[had.length - 1].end, mid = (w: Word) => (w.start + w.end) / 2;
  return [...(left ? heard.filter((w) => mid(w) < a).map((w) => ({ ...w, end: Math.min(w.end, a) })) : []), ...had, ...(right ? heard.filter((w) => mid(w) > b).map((w) => ({ ...w, start: Math.max(w.start, b) })) : [])];
}
