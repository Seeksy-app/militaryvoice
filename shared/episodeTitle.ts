/**
 * A recording's stored name, made fit to post: Radio recordings are saved as
 * "<Show> · MilitaryVoices Radio · Mon, Nov 16", and clean versions get " (clean)"
 * on the end. Neither belongs in a YouTube or LinkedIn title (Frank, 22 Nov 2026:
 * his talk was about to go out as "Bounce Back in Business & Life · MilitaryVoices
 * Radio · Mon, Nov 16").
 */
export function postableTitle(raw: string): string {
  let t = String(raw ?? "").trim();
  for (let i = 0; i < 3 && /\(clean\)$/i.test(t); i++) t = t.replace(/\s*\(clean\)$/i, "").trim();
  t = t.replace(/\s*·\s*MilitaryVoices Radio(\s*·.*)?$/i, "").trim();
  return t || String(raw ?? "").trim();
}

/** The recording a copy of ours was made from (egress ids "CLEAN_12", "CLEAN_EDIT_12_1798…"), or null for anything else. */
export const copyOf = (egressId: string): number | null => Number(/^CLEAN_(?:EDIT_)?(\d+)(?:_|$)/.exec(egressId ?? "")?.[1]) || null;

/**
 * A recording's name without the ending we put on our own copy, " (edited)" or " (clean)". The Library keeps it, to tell
 * the copies apart; an episode made from one starts without it (PM, 24 Dec 2026: "(edited)" went out in a public title).
 * Only our copy, only its own ending, only at the very end: a name somebody typed is never touched.
 */
export function withoutCopyEnding(title: string, egressId: string): string {
  const t = String(title ?? "");
  if (copyOf(egressId) === null) return t;
  const end = egressId.startsWith("CLEAN_EDIT_") ? " (edited)" : " (clean)";
  return t.endsWith(end) ? t.slice(0, -end.length).trimEnd() || t : t;
}

/** The title a new episode starts with. An edit of a clean copy has two of our endings, so each copy it came from is followed back. */
export async function episodeTitleFrom<R extends { title: string; egressId: string }>(rec: R, find: (id: number) => Promise<R | undefined>): Promise<string> {
  let title = rec.title, from: R | undefined = rec;
  for (let i = 0; i < 4 && from; i++) {
    const src = copyOf(from.egressId);
    if (src === null) break;
    title = withoutCopyEnding(title, from.egressId);
    from = await find(src).catch(() => undefined);
  }
  return title;
}
