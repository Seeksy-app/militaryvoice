import { useEffect } from "react";
import { useRoomContext } from "@livekit/components-react";
import { ConnectionState, RoomEvent, Track, type LocalTrackPublication, type Participant, type Room } from "livekit-client";
import { isOffStage } from "@/components/room/offStage";
import { ignoreKeptShare } from "@/components/room/keepShare";

/**
 * Off stage is private (PM for Andrew, 19 Dec). A guest sent backstage (My Studio: stage "off") or waiting in an
 * event's green room (state not "On stage") keeps their mic and camera published, so the host, the crew and the
 * green room can still talk with them. But public viewers sit in the same LiveKit room, and with the SDK's default
 * auto-subscribe every viewer's browser was sent those tracks, silent on the page and audible with dev tools.
 *
 * The watch pages now subscribe only to who's on stage (useStageRoom). This is the other half, enforced by the SFU
 * rather than by trusting the viewer's page: while off stage, the guest's own page allows only the people who can
 * see them in the room (host, crew, other guests, Alex) to receive their tracks. Viewers are hidden, or "viewer-",
 * so they're never on that list. On stage, everyone may subscribe again, which is what the recorder and the stream
 * need. The recorder and the stream only ever play on-stage people, so they lose nothing.
 */

const isViewer = (p: Participant) => p.identity.startsWith("viewer-");

/**
 * Keeps the local participant's subscription permissions in step with their stage. Returns the stop function.
 * followMic (My Studio guests): the mic follows the stage, on the guest's own page only (Andrew, 19 Dec). Joining
 * backstage, it starts off; sent backstage, it goes off; brought on stage, it comes on. Only a change of stage moves
 * it, so a guest can unmute backstage to chat (only the room hears: see above) or mute on stage, and it stays. A host
 * still can't unmute anyone: nothing here runs on anyone's page but the guest's.
 */
export function guardBackstage(room: Room, opts: { followMic?: boolean } = {}): () => void {
  let last = "";
  let wasOff: boolean | undefined;
  let muteOnPublish = false;
  const followMic = (off: boolean) => {
    if (!opts.followMic || off === wasOff) return;
    const first = wasOff === undefined;
    wasOff = off;
    const me = room.localParticipant;
    if (first) {
      if (!off) return;
      // Joined backstage: the mic may not be published yet (LiveKitRoom turns it on after connecting).
      const mic = me.getTrackPublication(Track.Source.Microphone);
      if (mic?.track) void mic.mute().catch(() => {});
      else muteOnPublish = true;
      return;
    }
    muteOnPublish = false;
    void me.setMicrophoneEnabled(!off).catch(() => {});
  };
  const onPublished = (pub: LocalTrackPublication) => {
    if (!muteOnPublish || pub.source !== Track.Source.Microphone) return;
    muteOnPublish = false;
    void pub.mute().catch(() => {});
  };
  const apply = () => {
    const me = room.localParticipant;
    if (!me) return;
    const off = isOffStage(me.attributes);
    if (room.state === ConnectionState.Connected) followMic(off);
    const allowed = off ? Array.from(room.remoteParticipants.values()).filter((p) => !isViewer(p)).map((p) => p.identity).sort() : [];
    const key = off ? `off:${allowed.join(",")}` : "on";
    if (key === last) return;
    last = key;
    if (off) me.setTrackSubscriptionPermissions(false, allowed.map((participantIdentity) => ({ participantIdentity, allowAll: true })));
    else me.setTrackSubscriptionPermissions(true);
  };
  const reset = () => { last = ""; apply(); };
  room
    .on(RoomEvent.ParticipantAttributesChanged, apply)
    .on(RoomEvent.ParticipantConnected, apply)
    .on(RoomEvent.ParticipantDisconnected, apply)
    .on(RoomEvent.Connected, reset)
    .on(RoomEvent.Reconnected, reset)
    .on(RoomEvent.LocalTrackPublished, onPublished);
  apply();
  return () => {
    room
      .off(RoomEvent.ParticipantAttributesChanged, apply)
      .off(RoomEvent.ParticipantConnected, apply)
      .off(RoomEvent.ParticipantDisconnected, apply)
      .off(RoomEvent.Connected, reset)
      .off(RoomEvent.Reconnected, reset)
      .off(RoomEvent.LocalTrackPublished, onPublished);
  };
}

/** For pages inside a <LiveKitRoom> (My Studio). Renders nothing. Guests' mics follow the stage; the host's never do. */
export function BackstageGuard() {
  const room = useRoomContext();
  useEffect(() => {
    let stop: (() => void) | null = null;
    // The identity is only known once connected; a guest's is "guest-…".
    const start = () => { stop?.(); stop = guardBackstage(room, { followMic: room.localParticipant.identity.startsWith("guest-") }); };
    if (room.state === ConnectionState.Connected) start();
    room.on(RoomEvent.Connected, start);
    return () => { room.off(RoomEvent.Connected, start); stop?.(); };
  }, [room]);
  useEffect(() => ignoreKeptShare(room), [room]);
  return null;
}
