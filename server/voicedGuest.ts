/**
 * Who a recording's voiced intro names, for the intro preview: the same order the episode edit uses when it saves.
 * What was typed now; the guest saved in the editor's Guest card (setting cardguest:<recording id>); the last edit's
 * guest; the guest the recording was sent in with. "" is a solo episode, undefined means nobody has said yet.
 */
export function voicedGuest(typed: unknown, savedCard: string | null | undefined, lastEdit: string | undefined, sentIn: string | undefined): string | undefined {
  if (typeof typed === "string") return typed.trim().slice(0, 120);
  let card = "";
  try { const c = JSON.parse(savedCard || "{}") as { name?: unknown } | null; card = typeof c?.name === "string" ? c.name.trim().slice(0, 120) : ""; } catch { /* none saved */ }
  return card || (lastEdit ?? sentIn);
}
