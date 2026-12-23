// Which clips have two people in them, and which view each has now. The rules are in shared/clipView.ts.
import { inArray } from "drizzle-orm";
import { db, schemaIsReady } from "./storage.js";
import { getLayoutDefault } from "./layoutDefault.js";
import { parseClipOptions, recordings, type ClipRow } from "../shared/schema.js";
import { clipView, type ClipView } from "../shared/clipView.js";

/** By clip id, two-person clips only. A problem here never costs them the list: the choice just isn't offered. */
export async function viewsOf(list: ClipRow[]): Promise<Map<number, ClipView>> {
  const out = new Map<number, ClipView>();
  if (!list.length) return out;
  try {
    await schemaIsReady();
    const ids = Array.from(new Set(list.map((c) => c.recordingId)));
    const recs = new Map((await db.select({ id: recordings.id, suggestion: recordings.layoutSuggestion, options: recordings.clipOptions }).from(recordings).where(inArray(recordings.id, ids))).map((r) => [r.id, r]));
    const emails = Array.from(new Set(list.map((c) => c.email.trim().toLowerCase())));
    const defaults = new Map(await Promise.all(emails.map(async (e) => [e, await getLayoutDefault(e)] as const)));
    for (const c of list) {
      const r = recs.get(c.recordingId);
      const v = clipView({ editLayout: c.editLayout, recLayout: parseClipOptions(r?.options).layout, suggestion: r?.suggestion, accountDefault: defaults.get(c.email.trim().toLowerCase()) });
      if (v) out.set(c.id, v);
    }
  } catch (e) {
    console.error("[clip views]", (e as Error).message);
    out.clear();
  }
  return out;
}
