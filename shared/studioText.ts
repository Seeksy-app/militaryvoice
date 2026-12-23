// Two windows can be open on one studio (23 Dec 2026: a script was lost that way). Rules both sides use.

/** Whether `next` still holds most of `old`, so it was edited, not replaced: what both start and end with, against `old`. */
export function keepsMost(old: string, next: string): boolean {
  const a = old.trim(), b = next.trim();
  if (!a || b.includes(a)) return true;
  const max = Math.min(a.length, b.length);
  let p = 0, s = 0;
  while (p < max && a[p] === b[p]) p++;
  while (s < max - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  return (p + s) * 2 >= a.length;
}

export type Script = { id: string; name: string; text: string; at: string };

/**
 * A whole list sent by a window from before scripts were saved one at a time. It only adds and changes, and never
 * removes: what's missing from it may just be a script that window never knew about. Each one in it says when it was
 * last changed, so an old copy never goes over a newer one, and one deleted since (`gone`: id to when) stays deleted.
 */
export function mergeOldList(stored: Script[], sent: Script[], gone: Record<string, string>): { list: Script[]; added: number; changed: { before: Script; after: Script }[] } {
  const changed: { before: Script; after: Script }[] = [];
  const known = new Map(sent.map((x) => [x.id, x]));
  const list = stored.map((x) => {
    const y = known.get(x.id);
    if (!y || y.at <= x.at || (y.text === x.text && y.name === x.name)) return x;
    changed.push({ before: x, after: y });
    return y;
  });
  const fresh = sent.filter((y, i) => !stored.some((x) => x.id === y.id) && sent.findIndex((z) => z.id === y.id) === i && !(gone[y.id] && y.at <= gone[y.id]));
  return { list: [...fresh, ...list], added: fresh.length, changed };
}
