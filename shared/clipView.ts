// Who's in the picture of a two-person clip (Andrew, 23 Dec 2026): "both" people, or one of them up close ("speaker": one per camera
// shot; it doesn't follow the voice). Kept in the clip's own layout (clips.edit_layout) as "both" or "single", which is what the
// worker reads. Wide clips show the whole picture either way.
export type ClipView = "both" | "speaker";
export const isClipView = (v: unknown): v is ClipView => v === "both" || v === "speaker";

type Seen = {
  /** The clip's own layout; "" = the recording's own. */
  editLayout: string;
  /** The recording's layout from Make clips (undefined or "auto" = nothing chosen). */
  recLayout?: string;
  /** What the worker's look at the recording found (recordings.layout_suggestion). It can miss two people, never invent them. */
  suggestion: unknown;
  /** The account's saved default for two people. */
  accountDefault?: string;
};

const sawTwo = (raw: unknown): boolean => {
  try { const v = typeof raw === "string" ? JSON.parse(raw || "null") : raw; return v?.status === "done" && Number(v.people) >= 2; } catch { return false; }
};

/** The view a two-person clip has now, or null when we don't know of two people (the page then offers no choice). */
export function clipView({ editLayout, recLayout, suggestion, accountDefault }: Seen): ClipView | null {
  // Someone choosing how two people should look says there are two, even where the look missed them.
  const two = sawTwo(suggestion) || ["both", "stacked", "side", "single"].includes(editLayout) || ["stacked", "side"].includes(recLayout ?? "");
  if (!two) return null;
  const rec = recLayout && recLayout !== "auto" ? recLayout : "";
  // The same order as the worker (framingFor): this clip, the recording, the account's default, then both.
  return (editLayout || rec || accountDefault) === "single" ? "speaker" : "both";
}

/** What to keep on the clip for a view. Back to both on a recording that already shows both: its own look again (a Radio stack stays one). */
export const layoutForView = (view: ClipView, recLayout?: string): string =>
  view === "speaker" ? "single" : ["radio", "stacked", "side", "both"].includes(recLayout ?? "") ? "" : "both";
