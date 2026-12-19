import { useEffect } from "react";
import { useRoomContext } from "@livekit/components-react";
import { RoomEvent, type Participant, type Room } from "livekit-client";
import { isOffStage } from "@/components/room/offStage";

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

/** Keeps the local participant's subscription permissions in step with their stage. Returns the stop function. */
export function guardBackstage(room: Room): () => void {
  let last = "";
  const apply = () => {
    const me = room.localParticipant;
    if (!me) return;
    const off = isOffStage(me.attributes);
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
    .on(RoomEvent.Reconnected, reset);
  apply();
  return () => {
    room
      .off(RoomEvent.ParticipantAttributesChanged, apply)
      .off(RoomEvent.ParticipantConnected, apply)
      .off(RoomEvent.ParticipantDisconnected, apply)
      .off(RoomEvent.Connected, reset)
      .off(RoomEvent.Reconnected, reset);
  };
}

/** For pages inside a <LiveKitRoom> (My Studio). Renders nothing. */
export function BackstageGuard() {
  const room = useRoomContext();
  useEffect(() => guardBackstage(room), [room]);
  return null;
}
