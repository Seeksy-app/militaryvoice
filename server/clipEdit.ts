// PUT /api/host/clips/:id/edit: the Edit clip window's one save (shared/clipEdit.ts has the rules). Everything is read and checked
// first, then written in one statement: all of it or none. The clip is made again once, without credits; the old video stays
// until the new one is in. The older calls (POST .../text, PUT .../framing) stay for pages that are already open.
import type { Express, Request, RequestHandler } from "express";
import { eq, sql } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { asked, byShape, drawnNow, PAST_OFF, pastOn, read, rowsOf, seenIn, THREE_OFF, threeOn } from "./clipFraming.js";
import { viewsOf } from "./clipViews.js";
import { clips, parseClipOptions, type RecordingRow } from "../shared/schema.js";
import { layoutForView } from "../shared/clipView.js";
import { changesAll, readEdit } from "../shared/clipEdit.js";
import { goesPast, keyFor, type FramedShape, type Frames } from "../shared/clipFraming.js";

export function registerClipEdit(app: Express, requireHostSession: RequestHandler, deps: { showName: (rec: RecordingRow) => Promise<string> }): void {
  /** { trim, title, subtitle, captionStyle, view, pair, frames, caption }: only what changed. A refusal says which part, and nothing is kept. */
  app.put("/api/host/clips/:id/edit", requireHostSession, async (req: Request, res) => {
    try {
      const id = Number(req.params.id), me = (getSessionEmail(req) ?? "").trim().toLowerCase();
      const c = me && Number.isInteger(id) && id > 0 && id < 2 ** 31 ? await storage.getClip(id) : undefined;
      const rec = c && c.email.trim().toLowerCase() === me ? await storage.getRecording(c.recordingId) : undefined;
      if (!c || !rec) return res.status(404).json({ message: "That clip isn't in your Library anymore." });
      const [rows, views, show] = await Promise.all([rowsOf(c.id), viewsOf([c]), c.subtitle ? "" : deps.showName(rec)]);
      const view = views.get(c.id)?.view ?? null, each = views.get(c.id)?.views ?? {}, pair = views.get(c.id)?.pair ?? null, seen = seenIn(rows), saved = await drawnNow(byShape(rows, "video"), c.email), failed = c.editStatus === "failed";
      // The last change didn't make it into the video: that's what they see in the window, and what they build on.
      const now = {
        startSec: c.startSec, endSec: c.endSec, title: (failed && c.editTitle) || c.title, subtitle: failed && c.editTitle ? c.editSubtitle : c.subtitle || show, captionStyle: c.captionStyle, caption: c.caption, view, views: each, pair, people: seen?.people?.length ?? 0, unknown: !seen,
        shapes: (["vertical", "square"] as const).filter((s) => (s === "vertical" ? c.verticalUrl : c.squareUrl)), cuts: seen?.cuts === true, length: rec.durationSec || 0,
      };
      const got = readEdit(req.body, now);
      if ("no" in got) return res.status(400).json(got.no);
      if ((got.edit.view === "all" || got.edit.pair) && !(await threeOn(c.email))) return res.status(400).json({ part: "view", message: THREE_OFF });
      const over = (["vertical", "square"] as const).find((s) => goesPast(got.edit.frames?.[s] as Frames | null | undefined));
      if (over && !(await pastOn(c.email))) return res.status(400).json({ part: "frames", shape: over, message: PAST_OFF });
      const e = got.edit, after = (s: FramedShape) => keyFor(e.view ?? each[s] ?? view ?? "speaker", e.view ? e.pair : pair);
      // The same framing again isn't a change.
      const frames = Object.entries(e.frames ?? {}).filter(([s, f]) => JSON.stringify(f) !== JSON.stringify(saved[s as FramedShape]?.[after(s as FramedShape)] ?? null)) as [FramedShape, unknown][];
      // A framing remake that failed and nothing else waiting: only those shapes are missing it.
      const stuck = failed ? now.shapes.filter((s) => rows.some((r) => r.kind === "redo" && r.shape === s && read(r.value) === asked(c, c.editTitle, c.editSubtitle))) : [];
      const all = changesAll(e) || (failed && !stuck.length), remake = all || failed || frames.length > 0;
      if (!remake) {
        // The words to post with it aren't in the video.
        if (e.caption !== undefined) await db.update(clips).set({ caption: e.caption }).where(eq(clips.id, c.id));
        return res.json({ ok: true, remaking: false });
      }
      if (c.editStatus === "queued" || c.editStatus === "running") return res.status(409).json({ message: "That clip is already being updated. Try again when it's done." });
      const title = e.title ?? now.title, subtitle = e.subtitle ?? now.subtitle, at = new Date().toISOString();
      const next: { startSec?: number; endSec?: number; captionStyle?: string; caption?: string; editLayout?: string } = {
        ...(e.startSec !== undefined ? { startSec: e.startSec, endSec: e.endSec! } : {}), ...(e.captionStyle !== undefined ? { captionStyle: e.captionStyle } : {}), ...(e.caption !== undefined ? { caption: e.caption } : {}),
        ...(e.view !== undefined ? { editLayout: layoutForView(e.view, parseClipOptions(rec.clipOptions).layout) } : {}),
      };
      const only = all ? [] : now.shapes.filter((s) => stuck.includes(s) || frames.some(([f]) => f === s));
      // A clip with no video yet keeps the list of shapes it was asked for; one that has some is made again in those.
      const hasVideo = !!(c.url || c.verticalUrl || c.squareUrl), editShapes = only.length ? `only:${only.join(",")}` : hasVideo ? "" : c.editShapes;
      const columns: Record<string, unknown> = { ...(next.startSec !== undefined ? { start_sec: next.startSec, end_sec: next.endSec } : {}), ...(next.captionStyle !== undefined ? { caption_style: next.captionStyle } : {}), ...(next.caption !== undefined ? { caption: next.caption } : {}), ...(next.editLayout !== undefined ? { edit_layout: next.editLayout } : {}), edit_title: title, edit_subtitle: subtitle, edit_status: "queued", edit_error: "", edit_shapes: editShapes, edit_at: at };
      // If only the framing was waiting and this fails, it can be asked for again (server/clipFraming.ts).
      // Which of three people, for a clip that has three as we know it or as the page found. Not known yet: how the clip was laid
      // out before is kept as well, for when the worker isn't sure of three (server/clipFraming.ts, notThree).
      const who = e.view === "all" ? [0, 1, 2] : e.pair ?? null;
      // Both people, picked now on a clip that didn't show both: the same, for when only one is found (notTwo). Already waiting from a try that failed: that's the one to go back to.
      const waiting = rows.some((r) => r.kind === "was"), twoNow = !who && next.editLayout === "both" && c.editLayout !== "both" && !waiting;
      const rowsToKeep = [...(who ? [["who", "", "", who], ...(now.people === 3 || waiting ? [] : [["was", "", "", c.editLayout]])] : twoNow ? [["was", "", "", c.editLayout]] : []), ...frames.filter(([, f]) => f !== null).map(([shape, f]) => ["video", shape, after(shape), f]), ...only.map((shape) => ["redo", shape, "", asked({ ...c, ...next }, title, subtitle)])];
      const back = frames.filter(([, f]) => f === null).map(([shape]) => shape), list = (v: ReturnType<typeof sql>[]) => sql.join(v, sql`, `);
      // One statement, so all of it or none (our database handle has no transactions). And only if nobody changed the clip since we
      // read it, another window or the worker: two saves can't end up half and half.
      const r = await db.execute(sql`with mine as (
          update clips set ${list(Object.entries(columns).map(([k, v]) => sql`${sql.identifier(k)} = ${v}`))} where id = ${c.id} and edit_status = ${c.editStatus} and edit_at = ${c.editAt} returning id)
        ${back.length ? sql`, gone as (delete from clip_framing f using mine where f.clip_id = mine.id and f.kind = 'video' and (f.shape, f.view) in (${list(back.map((x) => sql`(${x}, ${after(x)})`))}))` : sql``}
        ${rowsToKeep.length ? sql`, kept as (insert into clip_framing (clip_id, kind, shape, view, value, updated_at)
          select mine.id, v.kind, v.shape, v.view, v.value, ${at}::text from mine cross join (values ${list(rowsToKeep.map(([k, x, w, v]) => sql`(${k}::text, ${x}::text, ${w}::text, ${JSON.stringify(v)}::text)`))}) as v(kind, shape, view, value)
          on conflict (clip_id, kind, shape, view) do update set value = excluded.value, updated_at = excluded.updated_at)` : sql``}
        select id from mine`);
      if (!((r as { rows?: unknown[] }).rows ?? (r as unknown as unknown[])).length) return res.status(409).json({ message: "That clip was just changed in another window. Reload the page and try again." });
      res.json({ ok: true, remaking: true });
    } catch (err) {
      // Never the whole message: it carries the query, with their words in it.
      console.error("[clip edit]", String((err as { cause?: Error }).cause?.message ?? (err as Error).message).slice(0, 160));
      res.status(502).json({ message: "Couldn't save that. Nothing was changed. Try again in a minute." });
    }
  });
}
