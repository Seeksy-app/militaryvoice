// MilitaryVoices Radio: recorded episodes (VOD), 1 Dec 2026 (PM, from Andrew: "let them upload their media if they
// are doing VOD"; "we have all day to finish everything").
//
// A booking is "live" or "recorded". A recorded booking's file goes up from the booth (the browser puts it in R2 with
// the same upload as everything else, show-assets/<key>), then the media check on the VPS probes it, measures it and
// makes a playable copy when it needs one. Only a file that passed and fits the slot's on-air time becomes the
// booking's recordingUrl (showFormat "prerecorded"), which is what the program rolls. Until then the program treats
// the slot as live (a card and the music bed), so a missing or refused file never plays dead air.
//
// The state lives in site_settings "dx:vod:<signupId>". Only this module reads or writes it, and it imports no route
// module (booth.ts and digitalExperience.ts both import it; no cycle).
import { eq } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { startMediaCheck, mediaCheckOf, onMediaCheckDone } from "./mediaCheck.js";
import { signedRecordingUrl } from "./recordingStorage.js";
import { signups, type EventRow, type SignupRow } from "../shared/schema.js";

export type VodState = "none" | "checking" | "ready" | "refused";
type Stored = { key: string; fileName: string; checkId: number; state: Exclude<VodState, "none">; reason: string; durationSec: number; playKey: string; at: string };
/** What the booth and the account page show. */
export type VodStatus = { format: "live" | "recorded"; state: VodState; fileName: string; durationSec: number; maxSec: number; reason: string; changesCloseAtUtc: string };

/** Changes (the format, the file) close this long before the booking starts, so a file is checked before it's needed. */
export const VOD_CLOSE_MIN = 30;
export const UPLOAD_KEY = /^show-assets\/[\w.-]{1,200}$/;
const vodKey = (id: number) => `dx:vod:${id}`;

async function readVod(id: number): Promise<Stored | null> {
  try { const v = JSON.parse((await storage.getSetting(vodKey(id))) ?? "") as Stored; return v?.key ? v : null; } catch { return null; }
}
const writeVod = (id: number, v: Stored | null) => storage.setSetting(vodKey(id), v ? JSON.stringify(v) : "");
const setSignup = (id: number, patch: { showFormat?: string; recordingUrl?: string }) => db.update(signups).set(patch).where(eq(signups.id, id));

/** On-air seconds the booking has: its slots less the buffer (24 min for a half hour, 54 for an hour). */
export function onAirSecOf(ev: EventRow, s: Pick<SignupRow, "slotSpan">): number {
  return Math.max(1, (s.slotSpan || 1) * ev.slotMinutes - ev.bufferMinutes) * 60;
}
const startMsOf = (ev: EventRow, s: Pick<SignupRow, "slotIndex">) => Date.parse(ev.startAtUtc) + s.slotIndex * ev.slotMinutes * 60_000;
export const vodChangesCloseMs = (ev: EventRow, s: Pick<SignupRow, "slotIndex">) => startMsOf(ev, s) - VOD_CLOSE_MIN * 60_000;

const mins = (sec: number) => `${Math.ceil(sec / 60)} minutes`;
/** A recorded booking is one whose format says so, file or not. Nov's share-link bookings stay as they were. */
export const isRecorded = (s: Pick<SignupRow, "showFormat">) => s.showFormat === "prerecorded";

export async function vodStatus(ev: EventRow, s: SignupRow): Promise<VodStatus> {
  const v = await readVod(s.id);
  const recorded = isRecorded(s);
  // A recorded booking made some other way (an admin pasted a file) counts as ready.
  const state: VodState = !recorded ? "none" : v ? v.state : s.recordingUrl ? "ready" : "none";
  return {
    format: recorded ? "recorded" : "live",
    state,
    fileName: recorded && v ? v.fileName : "",
    durationSec: recorded && v ? v.durationSec : 0,
    maxSec: onAirSecOf(ev, s),
    reason: recorded && v?.state === "refused" ? v.reason : "",
    changesCloseAtUtc: new Date(vodChangesCloseMs(ev, s)).toISOString(),
  };
}

/** Live or recorded. Going live drops the file; going recorded waits for one. */
export async function setVodFormat(s: SignupRow, format: "live" | "recorded"): Promise<void> {
  if (format === "live") {
    await setSignup(s.id, { showFormat: "live", recordingUrl: "" });
    await writeVod(s.id, null);
  } else if (!isRecorded(s)) {
    await setSignup(s.id, { showFormat: "prerecorded", recordingUrl: "" });
  }
}

/** A file is up (key from the upload route): check it. The booking keeps no file until the check passes. */
export async function startVodCheck(s: SignupRow, key: string, fileName: string): Promise<void> {
  const url = await signedRecordingUrl(key, 24 * 3600);
  await setSignup(s.id, { showFormat: "prerecorded", recordingUrl: "" });
  const checkId = await startMediaCheck({ url, key, tag: `radio:${s.id}` });
  await writeVod(s.id, { key, fileName: fileName.slice(0, 120), checkId, state: "checking", reason: "", durationSec: 0, playKey: "", at: new Date().toISOString() });
}

export async function removeVodFile(s: SignupRow): Promise<void> {
  await setSignup(s.id, { recordingUrl: "" });
  await writeVod(s.id, null);
}

/** The host's own look at the file that will air (the playable copy when one was made). */
export async function vodPreviewUrl(s: SignupRow): Promise<string> {
  const v = await readVod(s.id);
  const key = v?.state === "ready" ? v.playKey || v.key : "";
  return key ? signedRecordingUrl(key, 3600) : "";
}

/** A check finished: only the booking's latest check counts (an older upload's result is ignored). */
async function checkDone(c: Awaited<ReturnType<typeof mediaCheckOf>> & {}, tag: string): Promise<void> {
  if (!tag.startsWith("radio:")) return;
  const id = Number(tag.slice(6));
  const v = await readVod(id);
  if (!v || v.checkId !== c.id) return;
  const s = await storage.getSignupById(id);
  const ev = s ? await storage.getEventById(s.eventId) : undefined;
  if (!s || !ev || s.status === "cancelled" || !isRecorded(s)) return;
  const durationSec = Math.round(c.durationSec ?? 0);
  const max = onAirSecOf(ev, s);
  let reason = c.status === "ok" ? "" : c.reason || "We couldn't check this file. Add it again, or try another copy.";
  if (!reason && durationSec > max + 30) {
    reason = `It runs ${mins(durationSec)}, and your time has ${mins(max)} on air. Trim it${(s.slotSpan || 1) < 2 ? ", or book an hour" : ""}, and add it again.`;
  }
  if (!reason && !c.hasAudio) reason = "It has no sound we can hear. Add a copy with sound.";
  const playKey = c.fixed?.key || "";
  await writeVod(id, { ...v, state: reason ? "refused" : "ready", reason, durationSec, playKey, at: new Date().toISOString() });
  await setSignup(id, { recordingUrl: reason ? "" : playKey || v.key });
}

let registered = false;
/** Once at startup (booth.ts calls it). */
export function listenForVodChecks(): void {
  if (registered) return;
  registered = true;
  onMediaCheckDone(checkDone as never);
}
