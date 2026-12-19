import { useCallback, useEffect, useRef, useState } from "react";
import {
  ConnectionQuality,
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from "livekit-client";
import { apiRequest } from "@/lib/queryClient";
import { guardBackstage } from "@/components/room/backstageGuard";

// Connects a speaker to the LiveKit room behind their studio and publishes the
// camera and mic they already granted us. Everyone in the room publishes, green
// room included, so the producer can check them before they're on air; who
// actually reaches the broadcast is decided by the composite, not here.

export interface RoomPeer {
  identity: string;
  name: string;
  /** "Green room" or "On stage", mirrored from our own database by the server. */
  state: string;
  videoTrack: RemoteTrack | null;
  audioTrack: RemoteTrack | null;
  /** You. Your picture goes on the stage with the others; your sound never plays back to you. */
  self?: boolean;
  /** Whoever is running the room from the console. */
  isHost?: boolean;
  title?: string;
  photoUrl?: string;
}

interface Args {
  /** Only connect once they've joined and we actually have tracks to send. */
  enabled: boolean;
  clientKey: string;
  slug?: string;
  studioId?: number;
  stream: MediaStream | null;
}

type Status = "idle" | "connecting" | "connected" | "unavailable" | "error";

export function useStudioRoom({ enabled, clientKey, slug, studioId, stream }: Args) {
  const roomRef = useRef<Room | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [peers, setPeers] = useState<RoomPeer[]>([]);
  // Bumping this re-runs the connection. Phones drop the socket the moment the
  // tab goes to the background; without this the page sat there "connected"
  // in name only, heartbeating, while the producer saw an empty tile.
  const [attempt, setAttempt] = useState(0);
  const dropsRef = useRef(0);
  const reconnect = useCallback(() => setAttempt((a) => a + 1), []);

  useEffect(() => {
    // Joined is enough to be in the room: a guest with the camera still off
    // sees who's there (the studio host above all) and can hear them. The
    // camera and mic go out once they're on — the stream changing reconnects
    // with them published.
    if (!enabled) return;
    let cancelled = false;
    let room: Room | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const again = (delayMs: number) => {
      if (cancelled || retry) return;
      retry = setTimeout(() => {
        retry = null;
        if (!cancelled) setAttempt((a) => a + 1);
      }, delayMs);
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible" || cancelled) return;
      if (!room || room.state === ConnectionState.Disconnected) again(300);
    };
    document.addEventListener("visibilitychange", onVisible);

    const snapshot = (r: Room) => {
      const next: RoomPeer[] = [];
      r.remoteParticipants.forEach((p: RemoteParticipant) => {
        let video: RemoteTrack | null = null;
        let audio: RemoteTrack | null = null;
        p.trackPublications.forEach((pub: RemoteTrackPublication) => {
          if (!pub.track) return;
          // Camera switched off: the track stays but sends black, so show their picture instead.
          if (pub.kind === Track.Kind.Video && !pub.isMuted) video = pub.track;
          if (pub.kind === Track.Kind.Audio) audio = pub.track;
        });
        next.push({
          identity: p.identity,
          name: p.name || p.identity,
          state: p.attributes?.state ?? "Green room",
          videoTrack: video,
          audioTrack: audio,
          isHost: p.attributes?.role === "studio-host" || p.identity.startsWith("producer-"),
          title: p.attributes?.displayTitle || "",
          photoUrl: p.attributes?.photoUrl || "",
        });
      });
      // You are a participant too. The stage in the middle is what the
      // audience sees, and when you are on it the audience sees you.
      const me = r.localParticipant;
      if (me && me.trackPublications.size > 0) {
        let video: RemoteTrack | null = null;
        me.trackPublications.forEach((pub) => {
          if (pub.track && pub.kind === Track.Kind.Video) video = pub.track as unknown as RemoteTrack;
        });
        next.push({ identity: me.identity, name: me.name || me.identity, state: me.attributes?.state ?? "Green room", videoTrack: video, audioTrack: null, self: true });
      }
      setPeers(next);
    };

    (async () => {
      setStatus("connecting");
      let cfg: { configured: boolean; url?: string; token?: string };
      try {
        const res = await apiRequest("POST", "/api/studio/token", { clientKey, slug, studioId });
        cfg = await res.json();
      } catch {
        if (!cancelled) setStatus("error");
        return;
      }
      if (!cfg.configured || !cfg.url || !cfg.token) {
        if (!cancelled) setStatus("unavailable");
        return;
      }
      if (cancelled) return;

      room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;
      // Waiting in the green room is private: only the people in it may receive our tracks, never a viewer.
      guardBackstage(room);
      const refresh = () => room && snapshot(room);
      room
        .on(RoomEvent.ParticipantConnected, refresh)
        .on(RoomEvent.ParticipantDisconnected, refresh)
        .on(RoomEvent.TrackSubscribed, refresh)
        .on(RoomEvent.TrackUnsubscribed, refresh)
        .on(RoomEvent.TrackMuted, refresh)
        .on(RoomEvent.TrackUnmuted, refresh)
        .on(RoomEvent.ParticipantAttributesChanged, refresh)
        .on(RoomEvent.LocalTrackPublished, refresh)
        .on(RoomEvent.LocalTrackUnpublished, refresh)
        .on(RoomEvent.Disconnected, () => {
          if (cancelled) return;
          setStatus("idle");
          // Back off a little more each time, never more than half a minute.
          dropsRef.current += 1;
          again(Math.min(30_000, 2_000 * 2 ** Math.min(dropsRef.current - 1, 4)));
        });

      try {
        await room.connect(cfg.url, cfg.token);
        // Publish the tracks the page already has, so the local preview and the
        // meter keep working off the same stream.
        for (const track of stream?.getTracks() ?? []) {
          if (track.readyState === "ended") continue;
          const pub = await room.localParticipant.publishTrack(track);
          // Joined with the camera or mic already off: the room hears "muted", so the stage shows the photo, not black.
          if (!track.enabled) await pub.mute().catch(() => {});
        }
        if (cancelled) return;
        dropsRef.current = 0;
        setStatus("connected");
        snapshot(room);
      } catch {
        if (!cancelled) {
          setStatus("error");
          again(8_000);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
      document.removeEventListener("visibilitychange", onVisible);
      roomRef.current?.disconnect();
      roomRef.current = null;
    };
    // stream identity is what matters here, not its contents
  }, [enabled, clientKey, slug, studioId, stream, attempt]);

  /**
   * Connection health, read from the transport rather than guessed.
   *
   * LiveKit publishes a ConnectionQuality per participant, which is the same
   * signal the server uses to decide whether to drop someone's layer — so it
   * is the honest answer to "will I hold up", and it costs nothing to read.
   */
  const [quality, setQuality] = useState<{ label: string; detail: string; tone: "good" | "fair" | "poor" } | null>(null);
  useEffect(() => {
    if (!enabled) {
      setQuality(null);
      return;
    }
    const read = () => {
      const q = roomRef.current?.localParticipant?.connectionQuality;
      if (!q) return;
      if (q === ConnectionQuality.Excellent) {
        setQuality({ label: "Strong", detail: "Plenty of headroom for full quality video.", tone: "good" });
      } else if (q === ConnectionQuality.Good) {
        setQuality({ label: "Good", detail: "Steady. You'll go out clean.", tone: "good" });
      } else if (q === ConnectionQuality.Poor) {
        setQuality({ label: "Struggling", detail: "Your picture will soften and may stutter. Worth fixing before you're on.", tone: "poor" });
      } else {
        setQuality({ label: "Checking…", detail: "Measuring your connection.", tone: "fair" });
      }
    };
    read();
    const id = setInterval(read, 3000);
    return () => clearInterval(id);
  }, [enabled, status]);

  /** Camera or mic off, as the room sees it: muted, so the stage shows their photo instead of a black frame. */
  const setPublishedMuted = useCallback(async (kind: "video" | "audio", muted: boolean) => {
    const me = roomRef.current?.localParticipant;
    if (!me) return;
    for (const pub of Array.from(me.trackPublications.values())) {
      if (pub.kind !== (kind === "video" ? Track.Kind.Video : Track.Kind.Audio) || !pub.track) continue;
      await (muted ? pub.track.mute() : pub.track.unmute()).catch(() => {});
    }
  }, []);

  return { status, peers, reconnect, quality, setPublishedMuted };
}
