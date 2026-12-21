// The clean-episode jobs' side of the database: claiming one, and hearing it's still going. Rules: cleanRuns.ts.
import { and, asc, eq, sql } from "drizzle-orm";
import { recordings, type RecordingRow } from "../shared/schema.js";
import { db, schemaIsReady } from "./storage.js";
import { afterClaim, parseClean, QUIET_MIN } from "./cleanRuns.js";

/** A worker's "still on it": only touches one that's running, and as it was read, so a late beat can't undo "done". */
export async function beatClean(id: number, pct: number): Promise<void> {
  await schemaIsReady();
  const [row] = await db.select({ clean: recordings.clean }).from(recordings).where(eq(recordings.id, id));
  const c = parseClean(row?.clean);
  if (c?.status !== "running") return;
  await db.update(recordings).set({ clean: JSON.stringify({ ...c, pct, at: new Date().toISOString() }) })
    .where(and(eq(recordings.id, id), eq(recordings.clean, row.clean)));
}

/**
 * A clean-episode-only job: the clips are done, and the clean episode is queued again or its worker died mid-way.
 * A worker reports every minute, so 15 quiet minutes is a dead one. (One started before 21 Dec 2026 has no "since" and
 * keeps the old hour.) One that has been cut off too often is failed here instead of being claimed again.
 */
export async function claimCleanJob(): Promise<RecordingRow | undefined> {
  await schemaIsReady();
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const found = await db.select().from(recordings)
    .where(sql`status = 'Ready' and clip_status = 'done' and clean <> '' and (clean::jsonb->>'status' = 'queued'
      or (clean::jsonb->>'status' = 'running' and clean::jsonb->>'at' < case when clean::jsonb->>'since' is null then ${ago(60)}::text else ${ago(QUIET_MIN)}::text end))`)
    .orderBy(asc(recordings.id)).limit(5);
  for (const r of found) {
    const next = afterClaim(parseClean(r.clean)!);
    // Only as it was read: of two workers asking at once, one gets it and the other moves on to the next.
    const [row] = await db.update(recordings).set({ clean: JSON.stringify(next) })
      .where(and(eq(recordings.id, r.id), eq(recordings.clean, r.clean))).returning();
    if (row && next.status === "running") return row;
  }
  return undefined;
}
