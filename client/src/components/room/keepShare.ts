import { Room, RoomEvent, Track, type LocalTrackPublication, type RemoteTrackPublication, type RemoteParticipant } from "livekit-client";
import { apiRequest } from "@/lib/queryClient";
import { isOffStage } from "@/components/room/offStage";
import { isKeptShare } from "@shared/roomLook";

/**
 * Your shared screen stays on stage when you step off (Andrew, 23 Dec 2026). Off stage is private: backstageGuard.ts lets
 * no viewer receive anything from your connection, your mic and camera included, and LiveKit can't make an exception for
 * one track. So a copy of the screen goes out on a second, publish-only connection that carries nothing else. It starts
 * before you step off, so the picture never blinks, and ends when you're back on stage or stop sharing.
 */
type Kept = { sid: string; room: Room; end: () => void };
let kept: Kept | null = null;

export function dropKeptShare(): void {
  const k = kept;
  kept = null;
  k?.end();
}

async function start(main: Room, pub: LocalTrackPublication): Promise<void> {
  const sid = pub.trackSid;
  const sound = main.localParticipant.getTrackPublication(Track.Source.ScreenShareAudio)?.track?.mediaStreamTrack;
  const copies = [pub.track!.mediaStreamTrack, ...(sound ? [sound] : [])].map((t) => t.clone());
  const room = new Room({ adaptiveStream: false, dynacast: true });
  let back = 0;
  const me = main.localParticipant;
  const gone = (p: LocalTrackPublication) => { if (p.source === Track.Source.ScreenShare) mine(); };
  // Back on stage, their own share takes over; this one waits a moment so there's always one on screen.
  const moved = () => { window.clearTimeout(back); if (!isOffStage(me.attributes)) back = window.setTimeout(mine, 2500); };
  const end = () => {
    window.clearTimeout(back);
    main.off(RoomEvent.LocalTrackUnpublished, gone).off(RoomEvent.ParticipantAttributesChanged, moved).off(RoomEvent.Disconnected, mine);
    copies.forEach((t) => t.stop());
    void room.disconnect().catch(() => {});
  };
  const self: Kept = { sid, room, end };
  function mine() { if (kept === self) dropKeptShare(); else end(); }
  kept = self;
  main.on(RoomEvent.LocalTrackUnpublished, gone).on(RoomEvent.ParticipantAttributesChanged, moved).on(RoomEvent.Disconnected, mine);
  copies[0].addEventListener("ended", mine);
  try {
    const { url, token } = (await (await apiRequest("POST", "/api/host/my-studio/screen-token")).json()) as { url: string; token: string };
    if (kept !== self) return;
    await room.connect(url, token, { autoSubscribe: false });
    await room.localParticipant.publishTrack(copies[0], { source: Track.Source.ScreenShare, name: sid });
    if (copies[1]) await room.localParticipant.publishTrack(copies[1], { source: Track.Source.ScreenShareAudio, name: "screen_audio" });
    if (kept !== self) return end();
    // A moment for every viewer to have it on screen before the first one goes.
    await new Promise((r) => window.setTimeout(r, 1200));
  } catch (e) {
    mine();
    throw e;
  }
}

/**
 * Before stepping off: put the copy up. Waits for it, but never long enough to keep someone on stage who wants to leave.
 * False when it couldn't, and the screen leaves with them. Only a share that was on stage is kept: one started backstage
 * stays private.
 */
export async function keepShareUp(main: Room): Promise<boolean> {
  const pub = main.localParticipant.getTrackPublication(Track.Source.ScreenShare) as LocalTrackPublication | undefined;
  if (!pub?.track || pub.isMuted || isOffStage(main.localParticipant.attributes)) return true;
  if (kept?.sid === pub.trackSid) return true;
  dropKeptShare();
  return Promise.race([start(main, pub).then(() => true, () => false), new Promise<boolean>((r) => window.setTimeout(() => r(true), 4000))]);
}

/** People in the studio already get the screen from its sharer, so their pages leave the copy alone (or a shared tab would play twice). */
export function ignoreKeptShare(room: Room): () => void {
  const skip = (pub: RemoteTrackPublication, p: RemoteParticipant) => { if (isKeptShare(p.identity)) pub.setSubscribed(false); };
  const all = () => room.remoteParticipants.forEach((p) => p.trackPublications.forEach((pub) => skip(pub, p)));
  room.on(RoomEvent.TrackPublished, skip).on(RoomEvent.Connected, all);
  all();
  return () => { room.off(RoomEvent.TrackPublished, skip).off(RoomEvent.Connected, all); };
}
