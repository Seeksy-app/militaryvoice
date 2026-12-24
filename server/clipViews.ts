// Which clips have two people in them, and which view each has now. The rules are in shared/clipView.ts.
import { inArray, sql } from "drizzle-orm";
import { db, schemaIsReady } from "./storage.js";
import { getLayoutDefault } from "./layoutDefault.js";
import { parseClipOptions, recordings, type ClipRow } from "../shared/schema.js";
import { byShape, ensureFraming, madeOf, seenIn, whoIn, type FramingRow } from "./clipFraming.js";
import { clipView, pairOf, showsNow, type Shows } from "../shared/clipView.js";

/** By clip id, clips with two or three people only: what each shape's video shows, and the whole clip when they all show the same. A problem here never costs them the list: the choice just isn't offered. */
export async function viewsOf(list: ClipRow[]): Promise<Map<number, Shows>> {
  const out = new Map<number, Shows>();
  if (!list.length) return out;
  try {
    await schemaIsReady();
    const ids = Array.from(new Set(list.map((c) => c.recordingId)));
    const recs = new Map((await db.select({ id: recordings.id, suggestion: recordings.layoutSuggestion, options: recordings.clipOptions }).from(recordings).where(inArray(recordings.id, ids))).map((r) => [r.id, r]));
    const emails = Array.from(new Set(list.map((c) => c.email.trim().toLowerCase())));
    const defaults = new Map(await Promise.all(emails.map(async (e) => [e, await getLayoutDefault(e)] as const)));
    await ensureFraming();
    const got = await db.execute(sql`select clip_id, kind, shape, view, value, updated_at from clip_framing where kind in ('seen', 'who', 'auto', 'video') and clip_id in (${sql.join(list.map((c) => sql`${c.id}`), sql`, `)})`);
    const framing = new Map<number, FramingRow[]>();
    for (const x of ((got as { rows?: unknown[] }).rows ?? (got as unknown as unknown[])) as (FramingRow & { clip_id: number })[]) framing.set(Number(x.clip_id), [...(framing.get(Number(x.clip_id)) ?? []), x]);
    for (const c of list) {
      const r = recs.get(c.recordingId);
      const rows = framing.get(c.id) ?? [], seen = seenIn(rows), who = whoIn(rows), recLayout = parseClipOptions(r?.options).layout ?? "";
      const choice = clipView({ editLayout: c.editLayout, recLayout, suggestion: r?.suggestion, who, accountDefault: defaults.get(c.email.trim().toLowerCase()) });
      // Chosen for the clip or for the whole recording: that's what it shows, or is being made to show.
      const picked = !!c.editLayout || !["", "auto"].includes(recLayout);
      const v = showsNow({ picked, choice, pair: choice === "both" ? pairOf(who) : null, two: seen?.people?.length === 2, made: madeOf(rows), set: byShape(rows, "video"), shapes: (["vertical", "square"] as const).filter((s) => (s === "vertical" ? c.verticalUrl : c.squareUrl)) });
      if (v.view || Object.keys(v.views).length) out.set(c.id, v);
    }
  } catch (e) {
    console.error("[clip views]", (e as Error).message);
    out.clear();
  }
  return out;
}
