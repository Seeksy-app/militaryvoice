// "One correction fixes everywhere" (Andrew, 22 Dec roadmap, via PM): a show's spelling list. Each word is spelled the
// way the show spells it (a guest's name, a rank, a unit, an acronym), with the wrong spellings a speech-to-text pass
// gives it. The right spellings are sent to the speech-to-text pass as words to expect; the wrong ones are swapped for
// the right one in every new transcript, caption line and clip of that show. Pure, so it's tested
// (script/spellings.test.ts); the server (server/spellings.ts, server/nameFix.ts) and the clip worker use the same swap.

export interface Spelling { to: string; from: string[] }
/** One correction: the wrong spellings `from`, each swapped for `to`. */
export interface NameFix { to: string; from: string[] }

export const SPELLINGS_MAX = 200;
export const VARIANTS_MAX = 12;
export const KEYTERMS_MAX = 50;

/** A word or a few, as a show spells it: letters, digits, spaces and ' ’ . & / -, starting with a letter or digit. */
const OK = new RegExp("^[\\p{L}\\p{N}][\\p{L}\\p{N} '’.&/-]*$", "u");
export function cleanWord(v: unknown): string {
  const s = String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 60).trim();
  return OK.test(s) ? s : "";
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const WORD = (list: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map(esc).join("|")})(?![\\p{L}\\p{N}])`, "giu");

/** The text with each wrong spelling swapped for `to` (whole words, any capitals; ALL CAPS stays all caps); `n` counts the swaps. */
export function swapName(text: string, fix: NameFix): { text: string; n: number } {
  const from = fix.from.filter((v) => v && v !== fix.to);
  if (!from.length || !text) return { text, n: 0 };
  let n = 0;
  const out = text.replace(WORD(from), (m) => {
    if (m === fix.to) return m;
    n++;
    return m.length > 1 && m === m.toUpperCase() && m !== m.toLowerCase() ? fix.to.toUpperCase() : fix.to;
  });
  return { text: out, n };
}

/** Every correction in turn. */
export function swapAll(text: string, fixes: NameFix[]): { text: string; n: number } {
  let out = String(text ?? ""), n = 0;
  for (const f of fixes) { const s = swapName(out, f); out = s.text; n += s.n; }
  return { text: out, n };
}

/** A list as saved: clean words, no repeats, no chains (a word that's one entry's right spelling is never another's wrong one). */
export function cleanList(raw: unknown): Spelling[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: Spelling[] = [];
  for (const r of list) {
    const to = cleanWord((r as Spelling | null)?.to);
    if (!to || out.some((x) => x.to.toLowerCase() === to.toLowerCase())) continue;
    out.push({ to, from: cleanFrom((r as Spelling).from, to) });
    if (out.length >= SPELLINGS_MAX) break;
  }
  const rights = new Set(out.map((x) => x.to.toLowerCase()));
  return out.map((x) => ({ ...x, from: x.from.filter((f) => !rights.has(f.toLowerCase()) || f.toLowerCase() === x.to.toLowerCase()) }));
}

function cleanFrom(raw: unknown, to: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of Array.isArray(raw) ? raw : []) {
    const w = cleanWord(v);
    if (!w || w === to || seen.has(w.toLowerCase())) continue;
    seen.add(w.toLowerCase());
    out.push(w);
    if (out.length >= VARIANTS_MAX) break;
  }
  return out;
}

/**
 * Add a word (or more wrong spellings for one already there). `added`: the wrong spellings that weren't there before;
 * `created`: the word itself is new. The list comes back clean (see cleanList).
 */
export function addSpelling(list: Spelling[], to: string, from: string[] = []): { list: Spelling[]; added: string[]; created: boolean; full: boolean } {
  const word = cleanWord(to);
  if (!word) return { list, added: [], created: false, full: false };
  const at = list.findIndex((x) => x.to.toLowerCase() === word.toLowerCase());
  const had = at >= 0 ? list[at].from : [];
  if (at < 0 && list.length >= SPELLINGS_MAX) return { list, added: [], created: false, full: true };
  const merged: Spelling = { to: at >= 0 ? list[at].to : word, from: cleanFrom([...had, ...from], at >= 0 ? list[at].to : word) };
  // A spelling that becomes right here is no longer wrong anywhere else.
  const others = list.filter((_, i) => i !== at).map((x) => ({ ...x, from: x.from.filter((f) => f.toLowerCase() !== merged.to.toLowerCase()) }));
  const next = cleanList(at >= 0 ? [...others.slice(0, at), merged, ...others.slice(at)] : [...others, merged]);
  const now = next.find((x) => x.to === merged.to)?.from ?? [];
  const before = new Set(had.map((f) => f.toLowerCase()));
  return { list: next, added: now.filter((f) => !before.has(f.toLowerCase())), created: at < 0, full: false };
}

/** Take a word off, or only some of its wrong spellings (`only`). */
export function removeSpelling(list: Spelling[], to: string, only?: string[]): Spelling[] {
  const k = String(to ?? "").trim().toLowerCase();
  if (!only) return list.filter((x) => x.to.toLowerCase() !== k);
  const drop = new Set(only.map((f) => f.toLowerCase()));
  return list.map((x) => (x.to.toLowerCase() === k ? { ...x, from: x.from.filter((f) => !drop.has(f.toLowerCase())) } : x));
}

/** The corrections in a list (words with wrong spellings to swap). */
export function fixesOf(list: Spelling[]): NameFix[] {
  return list.filter((x) => x.from.length).map((x) => ({ to: x.to, from: x.from }));
}

/** The right spellings, for the speech-to-text pass to expect. */
export function keytermsOf(list: Spelling[]): string[] {
  return list.map((x) => x.to).slice(0, KEYTERMS_MAX);
}

/**
 * One episode's name fixes as they're saved ("namefix:<recording id>"): the newest at the top, as it always was, with the
 * ones before it in `earlier`, newest first. Until 24 Dec 2026 a second fix replaced the first, so a clip made again got
 * only the last name right.
 */
export const FIXES_MAX = 20;
export function savedFixes(raw: unknown): NameFix[] {
  const one = (v: unknown): NameFix | null => {
    const f = v as { to?: unknown; from?: unknown } | null, to = typeof f?.to === "string" ? f.to.trim().slice(0, 60) : "";
    const from = Array.isArray(f?.from) ? f!.from.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, 60)).filter((x) => x && x !== to).slice(0, VARIANTS_MAX) : [];
    return to && from.length ? { to, from } : null;
  };
  let v: unknown = raw;
  if (typeof raw === "string") { try { v = JSON.parse(raw || "null"); } catch { return []; } }
  const more = (v as { earlier?: unknown } | null)?.earlier;
  return [v, ...(Array.isArray(more) ? more : [])].map(one).filter((x): x is NameFix => !!x).slice(0, FIXES_MAX);
}
const sameFix = (a: NameFix, b: NameFix) => a.to === b.to && a.from.length === b.from.length && a.from.every((x, i) => x === b.from[i]);
/** What to save, newest first; "" for none. */
export const fixesText = (list: NameFix[]): string => (list.length ? JSON.stringify({ ...list[0], ...(list.length > 1 ? { earlier: list.slice(1, FIXES_MAX) } : {}) }) : "");
/** A new fix on top of the saved ones. The same one again moves to the top. */
export const withFix = (list: NameFix[], fix: NameFix): NameFix[] => [fix, ...list.filter((x) => !sameFix(x, fix))].slice(0, FIXES_MAX);
/** One fix taken out (it was undone), the others kept. */
export const withoutFix = (list: NameFix[], fix: NameFix): NameFix[] => { const at = list.findIndex((x) => sameFix(x, fix)); return at < 0 ? list : list.filter((_, i) => i !== at); };

/**
 * The saved fixes, for words heard fresh: each one says what its words should be now. A name fixed twice (A to B, then B
 * to C) comes out as the last spelling, and one put back (A to B, then B to A) stays put back.
 */
export function fixesNow(list: NameFix[]): NameFix[] {
  return list.map((f, i) => {
    let { to, from } = f;
    for (const newer of list.slice(0, i).reverse()) { from = from.filter((x) => x.toLowerCase() !== newer.to.toLowerCase()); to = swapName(to, newer).text; }
    return { to, from: from.filter((x) => x !== to) };
  }).filter((f) => f.from.length);
}
