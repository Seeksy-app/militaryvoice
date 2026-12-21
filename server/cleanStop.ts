// Stop one recording's clean episode (21 Dec 2026: Scoop's 567 kept being picked up again after their episode was cut by
// hand, and finishing would have filed a second copy and told them it was ready).
//
// Only the clean: the recording, its clips and their status aren't touched. The clean's state is emptied, so no worker
// picks it up and Pōstify shows no card for it, and a note is kept in settings, with what the state was. While that note
// is there, anything a worker still reports for it is ignored: no state, no Library copy, no notice. Cleaning it again,
// or clipping it again, takes the note away.
import type { Express, RequestHandler } from "express";
import { and, eq } from "drizzle-orm";
import { db, storage, schemaIsReady } from "./storage.js";
import { recordings } from "../shared/schema.js";

const KEY = (id: number) => `clean-stopped:${id}`;
const isStopped = async (id: number) => Boolean(await storage.getSetting(KEY(id)));

/** Writes a clean's state only if it's still what we read. */
async function swap(id: number, was: string, next: string): Promise<boolean> {
  const rows = await db.update(recordings).set({ clean: next }).where(and(eq(recordings.id, id), eq(recordings.clean, was))).returning({ id: recordings.id });
  return rows.length === 1;
}

/**
 * What a worker says about a clean, worked out from the state as it is right now (`next`; null: nothing to change).
 * False when it was stopped: then nothing more is done with it.
 */
export async function saveCleanReport(rec: { id: number; clean: string }, next: (was: string) => object | null): Promise<boolean> {
  await schemaIsReady();
  let was = rec.clean;
  for (let i = 0; i < 5; i++) {
    if (await isStopped(rec.id)) return false;
    const to = next(was);
    if (!to || await swap(rec.id, was, JSON.stringify(to))) return true;
    // Changed since we read it: look again, in case it was the stop.
    const [row] = await db.select({ clean: recordings.clean }).from(recordings).where(eq(recordings.id, rec.id)).limit(1);
    if (!row) return false;
    was = row.clean;
  }
  throw new Error("The clean's state kept changing.");
}

/** It may be cleaned again (asked for, or its clips are being made again). */
export async function allowClean(id: number): Promise<void> {
  if (await isStopped(id)) await storage.setSetting(KEY(id), "");
}

export type Stopped = { ok: true; id: number; title: string; was: string } | { ok: false; code: 404 | 409; message: string };
export async function stopClean(id: number): Promise<Stopped> {
  await schemaIsReady();
  const [rec] = await db.select({ id: recordings.id, title: recordings.title, clean: recordings.clean }).from(recordings).where(eq(recordings.id, id)).limit(1);
  if (!rec) return { ok: false, code: 404, message: "No such recording." };
  if (await isStopped(id)) return { ok: true, id, title: rec.title, was: "stopped" };
  let status = "";
  try { status = rec.clean ? String(JSON.parse(rec.clean).status ?? "") : ""; } catch { status = ""; }
  if (status !== "queued" && status !== "running") return { ok: false, code: 409, message: `Nothing to stop: its clean episode is ${status || "not being made"}.` };
  // The note first, so a report that lands in between is already ignored.
  await storage.setSetting(KEY(id), JSON.stringify({ at: new Date().toISOString(), was: rec.clean }));
  if (await swap(id, rec.clean, "")) return { ok: true, id, title: rec.title, was: status };
  await storage.setSetting(KEY(id), "");
  return { ok: false, code: 409, message: "It changed just now, so nothing was stopped. Try again." };
}

export function registerCleanStop(app: Express, requireAdmin: RequestHandler): void {
  /** Stop making this recording's clean episode. "Clean again" puts it back. */
  app.post("/api/admin/recordings/:id/clean/cancel", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ message: "Which recording?" });
    const r = await stopClean(id);
    if (!r.ok) return res.status(r.code).json({ message: r.message });
    console.log(`Clean episode of #${id} stopped (it was ${r.was}).`);
    res.json(r);
  });
}
