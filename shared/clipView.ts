// Who's in the picture of a two-person clip (Andrew, 23 Dec 2026): "both" people, or one of them up close ("speaker": one per camera
// shot; it doesn't follow the voice). Kept in the clip's own layout (clips.edit_layout) as "both" or "single", which is what the
// worker reads. Wide clips show the whole picture either way.
// Three people (24 Dec 2026): "all" is everyone; "both" is two of them, and says which (Pair). Both are kept in the layout as "both";
// which ones is a row beside the clip's framing (server/clipFraming.ts).
export type ClipView = "all" | "both" | "speaker";
export const isClipView = (v: unknown): v is ClipView => v === "all" || v === "both" || v === "speaker";
/** Two of three people, by their place in the recording (0 to 2), lower first. */
export type Pair = [number, number];
export const pairOf = (v: unknown): Pair | null => (Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n >= 0 && n <= 2) && v[0] < v[1] ? [v[0], v[1]] : null);
/** How many people a view shows. */
export const countFor = (v: ClipView | null): 1 | 2 | 3 => (v === "all" ? 3 : v === "both" ? 2 : 1);

type Seen = {
  /** The clip's own layout; "" = the recording's own. */
  editLayout: string;
  /** The recording's layout from Make clips (undefined or "auto" = nothing chosen). */
  recLayout?: string;
  /** What the worker's look at the recording found (recordings.layout_suggestion). It can miss two people, never invent them. */
  suggestion: unknown;
  /** Three people in this clip: who shows of them, all or two. Missing: not three. */
  who?: number[] | null;
  /** The account's saved default for two people. */
  accountDefault?: string;
};

const sawTwo = (raw: unknown): boolean => {
  try { const v = typeof raw === "string" ? JSON.parse(raw || "null") : raw; return v?.status === "done" && Number(v.people) >= 2; } catch { return false; }
};

/** The view a two-person clip has now, or null when we don't know of two people (the page then offers no choice). */
export function clipView({ editLayout, recLayout, suggestion, who, accountDefault }: Seen): ClipView | null {
  // Someone choosing how two people should look says there are two, even where the look missed them.
  const two = !!who || sawTwo(suggestion) || ["both", "stacked", "side", "single"].includes(editLayout) || ["stacked", "side"].includes(recLayout ?? "");
  if (!two) return null;
  const rec = recLayout && recLayout !== "auto" ? recLayout : "";
  // The same order as the worker (framingFor): this clip, the recording, the account's default, then both.
  return (editLayout || rec || accountDefault) === "single" ? "speaker" : who?.length === 3 ? "all" : "both";
}

type Shape = "vertical" | "square";
/** What was kept for a view; two of three people have a name of their own (shared/clipFraming.ts, keyFor). */
export type ByView<T> = Partial<Record<Shape, Partial<Record<string, T>>>>;
/** view: what the clip shows, or null when its shapes don't all show the same (or we don't know of two people). views: what each shape shows. */
export type Shows = { view: ClipView | null; views: Partial<Record<Shape, ClipView>>; /** Which two, when "both" is two of three people. */ pair?: Pair };
/**
 * What each shape's video really shows (24 Dec 2026, clip 614: the vertical had one person, the square both, and we knew of
 * neither). picked: they chose who's in it for this clip, so that's what every shape shows. choice: clipView's answer. two: the
 * worker saw two people in this clip. made: how it last framed each shape by itself. set: the framings they saved themselves.
 */
export function showsNow({ picked, choice, two, made, set, shapes, pair = null }: { picked: boolean; choice: ClipView | null; pair?: Pair | null; two: boolean; made: Partial<Record<Shape, ClipView>>; set: ByView<unknown>; shapes: readonly Shape[] }): Shows {
  const which = pair ? { pair } : {};
  if (picked && choice) return { view: choice, views: Object.fromEntries(shapes.map((s) => [s, choice])), ...which };
  if (!choice && !two) return { view: null, views: {} };
  const views: Shows["views"] = {};
  // Their own framing was drawn for the view we took the clip to have; everywhere else it's as the worker framed it.
  for (const s of shapes) { const k = choice ?? "speaker", v = set[s]?.[k === "both" && pair ? `both:${pair[0]},${pair[1]}` : k] ? k : made[s] ?? choice; if (v) views[s] = v; }
  const all = Array.from(new Set(Object.values(views)));
  return { view: all.length === 1 ? all[0] : all.length ? null : choice, views, ...which };
}

/** What to keep on the clip for a view. Back to both on a recording that already shows both: its own look again (a Radio stack stays one). */
export const layoutForView = (view: ClipView, recLayout?: string): string =>
  view === "speaker" ? "single" : ["radio", "stacked", "side", "both"].includes(recLayout ?? "") ? "" : "both";
