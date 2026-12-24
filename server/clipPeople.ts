// How many people each clip was made with, for finding clips that missed somebody (PM's yes, 24 Dec 2026). Reads only: nothing is
// changed, and no email, name, title or word of a clip is sent. An account is its studio's number.
import type { Express, RequestHandler } from "express";
import { and, asc, eq, gt, gte, inArray, sql } from "drizzle-orm";
import { db, schemaIsReady } from "./storage.js";
import { ensureFraming, madeOf, seenIn, type FramingRow } from "./clipFraming.js";
import { clips, personalStudios, recordings } from "../shared/schema.js";

/** The clip maker began framing each person on this day. */
const FROM = "2026-11-24", PAGE = 500, SHORT_SEC = 120;
const rowsIn = <T,>(r: unknown): T[] => ((r as { rows?: T[] }).rows ?? (r as T[])) ?? [];
const norm = (e: string) => e.trim().toLowerCase();
/** How many people the look at the whole recording saw; null before it has looked. */
const inRecording = (raw: string): number | null => { try { const v = JSON.parse(raw || "null") as { status?: string; people?: unknown } | null, n = Number(v?.people); return v?.status === "done" && Number.isInteger(n) && n >= 0 ? n : null; } catch { return null; } };

export function registerClipPeople(app: Express, requireAdmin: RequestHandler): void {
  /**
   * ?from=2026-11-24 (the day a clip was first made), ?after=<clip id>: 500 at a time, oldest first; next is null at the end.
   * account: the studio's number, null for somebody with no studio of their own. short: a recording of two minutes or less.
   * inRecording: people on screen in the recording. looked: the clip maker said what it saw when it last made the clip;
   * found: two or three people each in their own picture, or null for neither. shows: who's in each shape now.
   * maybeMissed: the recording has two or more, and the clip maker looked, saw one steady picture and didn't find them. A clip to look
   * at, not proof: a round table on one camera reads the same.
   */
  app.get("/api/admin/clip-people", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const from = req.query.from === undefined ? FROM : String(req.query.from), after = req.query.after === undefined ? 0 : Number(req.query.after);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !Number.isInteger(after) || after < 0 || after > 2 ** 31 - 1) return res.status(400).json({ message: "Send from as a day, like 2026-11-24, and after as a clip number." });
    try {
      await schemaIsReady(); await ensureFraming();
      const list = await db.select({ id: clips.id, recordingId: clips.recordingId, email: clips.email, createdAt: clips.createdAt, vertical: clips.verticalUrl, square: clips.squareUrl }).from(clips).where(and(gt(clips.id, after), gte(clips.createdAt, from))).orderBy(asc(clips.id)).limit(PAGE);
      const recs = new Map((list.length ? await db.select({ id: recordings.id, sec: recordings.durationSec, look: recordings.layoutSuggestion }).from(recordings).where(inArray(recordings.id, Array.from(new Set(list.map((c) => c.recordingId))))) : []).map((r) => [r.id, r]));
      const emails = Array.from(new Set(list.map((c) => norm(c.email)).filter(Boolean)));
      const accounts = new Map((emails.length ? await db.select({ id: personalStudios.id, email: personalStudios.ownerEmail }).from(personalStudios).where(inArray(sql`lower(${personalStudios.ownerEmail})`, emails)) : []).map((s) => [norm(s.email), s.id]));
      const framing = new Map<number, FramingRow[]>();
      if (list.length) for (const x of rowsIn<FramingRow & { clip_id: number }>(await db.execute(sql`select clip_id, kind, shape, view, value, updated_at from clip_framing where kind in ('seen', 'auto') and clip_id in (${sql.join(list.map((c) => sql`${c.id}`), sql`, `)})`))) framing.set(Number(x.clip_id), [...(framing.get(Number(x.clip_id)) ?? []), x]);
      const out = list.map((c) => {
        const r = recs.get(c.recordingId), rows = framing.get(c.id) ?? [], seen = seenIn(rows), made = madeOf(rows), people = inRecording(r?.look ?? ""), found = seen?.people?.length ?? null;
        return {
          clipId: c.id, account: accounts.get(norm(c.email)) ?? null, recordingId: c.recordingId, recordingSec: r?.sec ?? null, short: !!r && r.sec > 0 && r.sec <= SHORT_SEC, madeAt: c.createdAt,
          inRecording: people, looked: !!seen, found, switchesCameras: seen ? seen.cuts : null, shows: { vertical: c.vertical ? made.vertical ?? null : "none", square: c.square ? made.square ?? null : "none" }, maybeMissed: !!seen && !seen.cuts && found === null && (people ?? 0) >= 2,
        };
      });
      const count = (f: (x: (typeof out)[number]) => boolean) => out.filter(f).length;
      res.json({ from, count: out.length, short: count((x) => x.short), notLooked: count((x) => !x.looked), maybeMissed: count((x) => x.maybeMissed), clips: out, next: list.length === PAGE ? list[list.length - 1].id : null });
    } catch (e) { console.error("[clip people]", (e as Error).message); res.status(502).json({ message: "Couldn't read those." }); }
  });
}
