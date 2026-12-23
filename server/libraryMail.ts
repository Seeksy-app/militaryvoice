// "Your studio recording is in your Library" (Andrew via PM, 19 Dec 2026: Riccoh found a finished recording by himself).
//
// One email, to the studio's owner only, the first time a plain studio recording of theirs lands in the Library.
// Two paths can notice that a recording finished: LiveKit's egress_ended webhook (the normal one) and the reconcile
// sweep / admin recheck (settleRecording, for a missed callback). Both call this, and it claims "libmailed:<recording id>"
// with an insert that only one caller can win, so the two can never both send for the same recording.
//
// Never sent for: a recording that isn't Ready, under 60 seconds, one made in our own test studio (by its id, never by a word
// in the name: a show can be called "Test Pilot Stories"), one that began more than 48 hours ago (so a
// recheck of an old recording never mails anyone), anything that isn't the owner's own studio (a guest or crew member
// is never the recipient; Radio, live stream-ins and Zoom imports have their own emails), a segment of a longer
// recording that is still going, or an account on voiced production (Production accounts are quiet by design).
import { eq } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { voicedProduction } from "./hosting.js";
import { sendImportReadyEmail, type ImportReadyInput } from "./email.js";
import { personalStudios, siteSettings, type RecordingRow } from "../shared/schema.js";

export const LIBMAILED = "libmailed:";
const MIN_SEC = 60;
const FRESH_MS = 48 * 60 * 60 * 1000;

export interface LibraryMailDeps {
  /** The mailer; tests pass a capture so no real email goes anywhere. */
  send?: (v: ImportReadyInput) => Promise<boolean>;
  now?: number;
}

/** Our own test studios, by id: setting studios:test, "13" until it's changed. Empty = none. */
export const studioIds = (v: string | null | undefined): number[] => (v ?? "13").split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0);
const testStudios = async () => studioIds(await storage.getSetting("studios:test").catch(() => null));

/** Sends the email at most once for this recording. `why` says what happened, for the log and the tests. */
async function decide(rec: RecordingRow | undefined | null, deps: LibraryMailDeps): Promise<{ sent: boolean; why: string }> {
  const no = (why: string) => ({ sent: false, why });
  if (!rec?.id) return no("no recording");
  const to = (rec.email ?? "").trim().toLowerCase();
  if (rec.status !== "Ready") return no("not ready");
  if (!to) return no("no owner on it (Radio and event studios)");
  if ((rec.durationSec ?? 0) < MIN_SEC) return no("under a minute");
  const started = Date.parse(rec.startedAt);
  if (!Number.isFinite(started) || (deps.now ?? Date.now()) - started > FRESH_MS) return no("not new (no backfill)");

  // Only a recording in the owner's own studio, and only to that owner: the studio's owner on file must be the address on it.
  const file = String(rec.url ?? "");
  const mine = /^personal\/(\d+)\//.exec(file);
  if (mine) {
    if ((await testStudios()).includes(Number(mine[1]))) return no("our own test studio");
    const [studio] = await db.select().from(personalStudios).where(eq(personalStudios.id, Number(mine[1]))).limit(1);
    if (!studio || studio.ownerEmail.trim().toLowerCase() !== to) return no("not the studio owner");
    // A long recording is cut into segments; only the last one (nothing newer is recording) says "finished".
    if (studio.recordingEgressId && studio.recordingEgressId !== rec.egressId) return no("the recording is still going");
  } else if (rec.eventId > 0) {
    const ev = await storage.getEventById(rec.eventId);
    if (ev?.occasion !== "Personal studio" || (ev.ownerEmail ?? "").trim().toLowerCase() !== to) return no("not the studio owner");
  } else {
    return no("not a studio recording");
  }

  if (await voicedProduction(to)) return no("quiet (voiced production)");

  // One winner: the insert only returns a row to the first caller.
  const claimed = await db.insert(siteSettings).values({ key: LIBMAILED + rec.id, value: new Date().toISOString() }).onConflictDoNothing().returning({ key: siteSettings.key });
  if (!claimed.length) return no("already mailed");

  const send = deps.send ?? sendImportReadyEmail;
  let ok = false;
  try {
    ok = await send({ to, recordingId: rec.id, title: rec.title ?? "", startedAt: rec.startedAt, durationSec: rec.durationSec ?? 0, provider: "studio" });
  } catch (err) {
    console.error("Library email failed:", (err as Error).message);
  }
  // A send that failed or was held lets a later check try again; a sent one stays claimed.
  if (!ok) await db.delete(siteSettings).where(eq(siteSettings.key, LIBMAILED + rec.id)).catch(() => {});
  return ok ? { sent: true, why: "sent" } : no("the mailer didn't send it");
}

/** The same, with one log line per recording (its id and what happened, never an address), so the first real one can be checked. */
export async function mailStudioRecordingOnce(rec: RecordingRow | undefined | null, deps: LibraryMailDeps = {}): Promise<{ sent: boolean; why: string }> {
  const out = await decide(rec, deps);
  if (rec?.id) console.log(`Library email ${rec.id}: ${out.sent ? "sent to the studio owner" : `not sent (${out.why})`}`);
  return out;
}
