// The host's own place on stage (Andrew, 23 Dec 2026: "Backstage: host leaves the stage but stays in the room").
//
// The host's connection carries the same `stage` attribute guests have, so everything that hides a backstage guest (the
// recording, the stream, the watch page, captions, separate tracks) hides the host the same way. Two things are the
// host's alone, and live here: who may move whom, and staying backstage through a refresh. A refresh is a new
// connection with a new identity and a new token, so the choice is remembered for that room session.
import { storage } from "./storage.js";
import { rooms } from "./livekit.js";

/** The host's own connection: owner-<studio>-<hex>. Not an extra camera (owner-<studio>-cam-<hex>). */
export const isHostIdentity = (identity: string, studioId: number) => new RegExp(`^owner-${studioId}-[a-f0-9]+$`).test(identity);
const isCamera = (identity: string, studioId: number) => new RegExp(`^owner-${studioId}-cam-[a-f0-9]+$`).test(identity);
const isGuest = (identity: string) => /^guest-[a-z0-9]+$/i.test(identity);

/** Who may be brought on stage or sent backstage: guests and extra cameras by the host or a co-host; the host only by themselves. */
export function mayMove(identity: string, studioId: number, byCohost: boolean): { ok: true } | { ok: false; status: number; message: string } {
  if (isGuest(identity) || isCamera(identity, studioId)) return { ok: true };
  if (!isHostIdentity(identity, studioId)) return { ok: false, status: 400, message: "Only people and cameras in your studio can be moved." };
  return byCohost ? { ok: false, status: 403, message: "Only the host can move themselves." } : { ok: true };
}

type Saved = { sid: string; at: string };
const key = (studioId: number) => `studio-host-stage:${studioId}`;

/** The room session right now: its id and the host's connections in it. Null when nobody is in the room. Throws when LiveKit doesn't answer. */
async function session(studioId: number): Promise<{ sid: string; hosts: { identity: string; off: boolean }[] } | null> {
  const name = `my-${studioId}`;
  const [r] = await rooms().listRooms([name]);
  if (!r) return null;
  const people = await rooms().listParticipants(name);
  return { sid: r.sid, hosts: people.filter((p) => isHostIdentity(p.identity, studioId)).map((p) => ({ identity: p.identity, off: p.attributes?.stage === "off" })) };
}

/** The host moved themselves: remembered for this room session (forgotten when they come back on). */
export async function rememberHostStage(studioId: number, on: boolean): Promise<void> {
  if (on) { await storage.setSetting(key(studioId), ""); return; }
  const now = await session(studioId);
  await storage.setSetting(key(studioId), JSON.stringify({ sid: now?.sid ?? "", at: new Date().toISOString() } satisfies Saved));
}

/** Pure, for the tests. `now` is the room session (null: the room is closed; undefined: LiveKit didn't answer). */
export function hostStageOf(saved: Saved | null, now: { sid: string; hosts: { off: boolean }[] } | null | undefined, onAir: boolean): "on" | "off" {
  if (!saved) return "on";
  // Can't tell: private. They see "You're backstage" and one button brings them on.
  if (now === undefined) return "off";
  // Another window of theirs is on stage already, so this one isn't someone hiding.
  if (now?.hosts.some((h) => !h.off)) return "on";
  // The same session, or the show is still recording or live: they never came back on.
  return onAir || (!!now && now.sid === saved.sid) ? "off" : "on";
}

/** The stage a host's new connection starts on: "on", unless they went backstage in this same session. */
export async function hostStageFor(studioId: number, onAir: boolean): Promise<"on" | "off"> {
  const raw = (await storage.getSetting(key(studioId)).catch(() => "")) || "";
  if (!raw) return "on";
  let saved: Saved;
  try { saved = JSON.parse(raw) as Saved; } catch { return "on"; }
  const now = await session(studioId).catch(() => undefined);
  const stage = hostStageOf(saved, now, onAir);
  // Another show, or already back on stage: forget it.
  if (stage === "on" && !now?.hosts.length) await storage.setSetting(key(studioId), "").catch(() => {});
  return stage;
}
