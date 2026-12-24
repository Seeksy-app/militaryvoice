// A clip made again keeps the names its podcaster corrected (Andrew's yes, 24 Dec 2026). The words are heard afresh on every
// remake, one by one, so two kinds of correction got lost: a wrong spelling of two words ("La Verne"), and a name heard in yet
// another way that nobody has listed. Pure, so it's tested (script/keptWords.test.ts). Not sure: the word stays as it was heard.
export type Word = { text: string; start: number; end: number };
type Fix = { to: string; from: string[] };

const plain = (s: string) => s.toLowerCase().replace(/’/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
/** The word itself, without the 's of somebody's. */
const bare = (s: string) => plain(s).replace(/'s$/, "").replace(/[^\p{L}\p{N}]/gu, "");
const split = (s: string) => s.split(/\s+/).filter(Boolean);

/** These words in the time those took, each by its length. */
function spread(texts: string[], over: Word[]): Word[] {
  const start = over[0].start, span = over[over.length - 1].end - start, total = texts.reduce((n, t) => n + t.length + 1, 0);
  let at = start;
  return texts.map((text, i) => { const end = i === texts.length - 1 ? start + span : at + (span * (text.length + 1)) / total, w = { text, start: at, end }; at = end; return w; });
}

/** A wrong spelling of two words or more, said as separate words: swapped for the right one. The rest of the words are the very same. */
export function swapAcross(words: Word[], fixes: Fix[]): Word[] {
  const all = fixes.flatMap((f) => f.from.map((v) => ({ to: f.to, from: split(v).map(plain) }))).filter((f) => f.from.length > 1 && f.from.every(Boolean)).sort((a, b) => b.from.length - a.from.length);
  if (!all.length) return words;
  const out: Word[] = [];
  let found = false;
  for (let i = 0; i < words.length; ) {
    const hit = all.find((f) => f.from.every((w, k) => { const x = words[i + k]; return !!x && (k === f.from.length - 1 ? plain(x.text).replace(/'s$/, "") : plain(x.text)) === w; }));
    if (!hit) { out.push(words[i++]); continue; }
    const was = words.slice(i, i + hit.from.length), text = was.map((w) => w.text).join(""), loud = text === text.toUpperCase() && text !== text.toLowerCase();
    const before = was[0].text.match(/^[^\p{L}\p{N}]*/u)![0], after = was[was.length - 1].text.match(/(?:['’]s)?[^\p{L}\p{N}]*$/iu)![0], to = split(loud ? hit.to.toUpperCase() : hit.to);
    to[0] = before + to[0]; to[to.length - 1] += after;
    out.push(...spread(to, was)); i += was.length; found = true;
  }
  return found ? out : words;
}

/** 1: the same letters. 0: nothing alike. */
export function alike(a: string, b: string): number {
  if (!a || !b) return 0;
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return 1 - row[b.length] / Math.max(a.length, b.length);
}

/**
 * Names heard another way, put right from the saved words (said). A name is changed only where the words on both sides of it are the
 * same in the two, and what was heard sounds close to it. names: the corrected ones; nothing else is ever touched.
 */
export function keepNames(words: Word[], said: string, names: string[]): Word[] {
  const S = split(said).slice(0, 1500), s = S.map(bare), f = words.map((w) => bare(w.text)), n = s.length, m = f.length;
  if (!n || !m || m > 1500) return words;
  // The longest run of words the two have in common, in order: at[i] is where saved word i was heard, or -1.
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = s[i] && s[i] === f[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const at = new Array<number>(n).fill(-1);
  for (let i = 0, j = 0; i < n && j < m; ) { if (s[i] && s[i] === f[j]) at[i++] = j++; else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  const swaps: { from: number; to: number; text: string[] }[] = [];
  for (const name of names) {
    const want = split(name).map(bare).filter(Boolean);
    if (!want.length) continue;
    for (let i = 0; i + want.length <= n; i++) {
      if (!want.every((w, k) => s[i + k] === w) || want.every((_, k) => at[i + k] >= 0)) continue;
      const a = i ? at[i - 1] : -1, b = i + want.length < n ? at[i + want.length] : -1;
      if (a < 0 || b < 0) continue;
      const heard = f.slice(a + 1, b);
      if (!heard.length || heard.length > want.length + 1 || alike(heard.join(""), want.join("")) < 0.5) continue;
      swaps.push({ from: a + 1, to: b, text: S.slice(i, i + want.length) });
    }
  }
  if (!swaps.length) return words;
  const out: Word[] = [];
  for (let j = 0; j < m; ) {
    const x = swaps.find((w) => w.from === j);
    if (!x) { out.push(words[j++]); continue; }
    const was = words.slice(x.from, x.to), text = was.map((w) => w.text).join(""), loud = text.length > 1 && text === text.toUpperCase() && text !== text.toLowerCase();
    // The name as saved, with the ending that was heard now (a comma, an 's).
    const t = x.text.map((w) => w.replace(/^[^\p{L}\p{N}]+|(?:['’]s)?[^\p{L}\p{N}]*$/giu, "")).map((w) => (loud ? w.toUpperCase() : w));
    t[0] = was[0].text.match(/^[^\p{L}\p{N}]*/u)![0] + t[0]; t[t.length - 1] += was[was.length - 1].text.match(/(?:['’]s)?[^\p{L}\p{N}]*$/iu)![0];
    out.push(...spread(t, was)); j = x.to;
  }
  return out;
}
