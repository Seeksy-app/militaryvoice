import { createContext, useContext, useEffect, useRef, useState, type CSSProperties } from "react";
import { isKeptShare } from "@shared/roomLook";
import { videosOf } from "@/components/room/shareStage";
import { GripVertical } from "lucide-react";
import QRCode from "qrcode";
import type { StageThanks } from "@shared/stageMeta";
import {
  Room,
  RoomEvent,
  Track,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
  ConnectionQuality,
  type Participant,
} from "livekit-client";
import { fromCaptioner, readCaption, speakerLabel, type CaptionLine } from "@/components/captions/LiveCaptions";
import { isOffStage } from "@/components/room/offStage";

// The stage, as an audience sees it. Shared by two very different pages: the
// headless template LiveKit's recorder films, and the public watch page people
// open in a browser. Keeping one implementation means the broadcast and the
// website can't drift apart.

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;

export interface RoomMeta {
  /** Live captions (Engineering, 30 Nov): the watch page draws its own band, and the frame only when burnt in. */
  captionsWatch?: boolean;
  captionsBurn?: boolean;
  eventName?: string;
  studioName?: string;
  status?: string;
  fallbackPlaying?: boolean;
  fallbackVideoUrl?: string;
  fallbackLabel?: string;
  preVideoUrl?: string;
  preLabel?: string;
  eventStartAtUtc?: string;
  eventEndAtUtc?: string;
  logoUrl?: string;
  logoCorner?: string;
  logoSize?: number;
  /** Set when logoUrl is the podcaster's show logo: drawn small with its plate (ShowCorner). */
  logoPlate?: string;
  countdownEndsAtUtc?: string;
  countdownLabel?: string;
  currentSceneId?: number;
  /** Behind the cameras. Blank when it's switched off, so the player never decides. */
  backgroundUrl?: string;
  /** full · wide (16:9) · square — the shape each camera takes on stage. */
  tileFit?: string;
  /** One of Restream's six — how the people on stage share the frame. */
  stageLayout?: string;
  /** The producer's arrangement, identities comma-separated; first is the big picture. */
  stageOrder?: string;
  /** The clip shares the frame with the people, who sit in a column beside it. */
  stageMediaPeople?: boolean;
  /** The lower third that is on air. Blank when it's off. */
  bannerTitle?: string;
  bannerSubtitle?: string;
  /** The ticker crawling along the bottom. Blank when it's off. */
  tickerText?: string;
  stageMediaPlaying?: boolean;
  stageMediaUrl?: string;
  stageMediaKind?: string;
  stageMediaLabel?: string;
  /** The show the taken scene belongs to, for the card an empty stage holds. */
  stageCardName?: string;
  stageCardShow?: string;
  stageCardPhoto?: string;
  stageCardPhoto2?: string;
  stageCardSponsor?: string;
  stageCardSponsorLogo?: string;
  /** The desk hand-off slide: thanks to who just finished, with a QR code to their page. */
  stageThanks?: StageThanks | null;
  /** "We'll be right back": the studio host's emergency card. */
  brbOn?: boolean;
  /** The brand spot's clock: when the presenter starts speaking (epoch ms), and each scene's start in seconds after it. */
  spotT0?: number;
  spotBeats?: Record<string, number>;
  /** Film the spot's background alone: the presenter is recorded separately and laid over it in the edit. */
  spotHidePresenter?: boolean;
}

/**
 * Which standby to play. Before the event's start the pre-event card wins, so
 * a viewer arriving early is told when to come back rather than being shown
 * "we'll be right back", which reads as a show already in progress. Falls
 * through to the main standby whenever no pre-event card is set.
 */
function pickStandby(meta: RoomMeta): { url: string; label?: string } {
  const start = meta.eventStartAtUtc ? Date.parse(meta.eventStartAtUtc) : NaN;
  const beforeEvent = Number.isFinite(start) && Date.now() < start;
  if (beforeEvent && meta.preVideoUrl) return { url: meta.preVideoUrl, label: meta.preLabel };
  return { url: meta.fallbackVideoUrl ?? "", label: meta.fallbackLabel };
}

export interface StageTile {
  identity: string;
  name: string;
  /** e.g. "Host · Army Ranger" shown in the lower third */
  displayTitle?: string;
  /** A remote participant's track, or the producer's own local one when they're on camera. */
  video: Track | null;
  audio: Track | null;
  /** A shared screen's or tab's own sound (Share tab audio), kept apart so it never replaces their voice. */
  shareAudio?: Track | null;
  /** A kept share (keepShare.ts): the share it stands in for. */
  shareKey?: string;
  /** Their shared screen, apart from their camera (only when the stage asks for it: RoomPicture). */
  screen?: Track | null;
  /** Put on stage on purpose (a guest the host pressed On stage, the practice guest): drawn in every scene. */
  pinned?: boolean;
  /** When they came on stage (ms): the time the host pressed On stage, else when they joined. Seats fill in this order. */
  since?: number;
  /** They switched Show name off on their row in People: no name tag on stage, in the recording or live. */
  hideName?: boolean;
  speaking: boolean;
  /** An avatar, whose feed arrives on a chroma-key green background. */
  keyed?: boolean;
  /** Shown in their place while their camera is off. */
  photoUrl?: string;
  /** The photo fills the frame like a camera would (the practice guest: Andrew, 20 Dec, "show the full image"). */
  photoFill?: boolean;
  /** A host or co-host: placed after the guests. */
  host?: boolean;
  /** Their connection has gone: LiveKit says so, and nothing is arriving from them. LiveKit itself keeps them for ~20 seconds. */
  lost?: boolean;
}

/** Everything arriving from someone, in bytes: whether they're really still sending. */
async function bytesFrom(p: RemoteParticipant): Promise<number> {
  let n = 0;
  for (const pub of Array.from(p.trackPublications.values())) {
    const report = await (pub.track as RemoteTrack | undefined)?.getRTCStatsReport().catch(() => undefined);
    report?.forEach((s: { type?: string; bytesReceived?: number }) => { if (s.type === "inbound-rtp") n += s.bytesReceived ?? 0; });
  }
  return n;
}

/**
 * Joins a room read-only and reports whoever the producer has put on stage.
 * Green room participants are deliberately never returned: they are not on air.
 */
export function useStageRoom(
  url: string | null,
  token: string | null,
  muted: boolean,
  seedMeta?: RoomMeta,
  /** The recorder's copy of the stage, rather than a viewer's. */
  forRecording = false,
  /**
   * Who's on air, when the clock decides rather than a producer (the Digital
   * Experience): given a participant's attributes. `pickKey` changes when the
   * answer would (the next booking's turn), so the stage is read again.
   */
  pick?: (attributes: Record<string, string>) => boolean,
  pickKey?: string,
  /**
   * A shared screen as its own picture (Andrew, 20 Dec): `video` is the camera only and `screen` the share. Without
   * it (the older stages) `video` is whichever video they're sending, as before.
   */
  splitScreen = false,
) {
  const [tiles, setTiles] = useState<StageTile[]>([]);
  // Seeded from the record, then overwritten by the room's own metadata once
  // there is a room to read it from. Before the event there is not.
  const [meta, setMeta] = useState<RoomMeta>(seedMeta ?? {});
  // Captions arrive as data messages from a transcription agent sitting in the
  // room. Nothing here knows or cares which model produced them.
  const [caption, setCaption] = useState<CaptionLine | null>(null);
  const [connected, setConnected] = useState(false);
  const [failed, setFailed] = useState(false);
  const roomRef = useRef<Room | null>(null);
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const snapRef = useRef<() => void>(() => {});
  useEffect(() => { snapRef.current(); }, [pickKey]);

  useEffect(() => {
    if (seedMeta) setMeta((prev) => ({ ...seedMeta, ...prev }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(seedMeta ?? {})]);

  useEffect(() => {
    if (!url || !token) return;
    // Adaptive stream and dynacast are a viewer's economy: they ask for a
    // smaller layer when a tile is small, and stop a track the page is not
    // showing. The recorder has no such budget, and a six-way stage is exactly
    // the case that makes every tile small — so the more people are on, the
    // softer it would film them. It takes the full layer of every tile.
    const room = new Room({ adaptiveStream: !forRecording, dynacast: !forRecording });
    roomRef.current = room;
    let cancelled = false;

    const readMeta = (raw?: string) => {
      if (!raw || raw === "{}") return;   // an empty room must not clear the seed
      try {
        setMeta(JSON.parse(raw) as RoomMeta);
      } catch {
        /* metadata is data, not something to trust */
      }
    };

    // A connection that has died (a closed laptop, dead Wi-Fi). LiveKit says "lost" within seconds but only takes the
    // person out after about 20, and their last frame would stay up all that time. Its "lost" is checked against what is
    // really arriving, so a person counts again the moment their sound or picture does.
    const lost = new Set<string>();
    const watching = new Map<string, number>();
    const watchLost = (quality: ConnectionQuality, p: Participant) => {
      if (!splitScreen || cancelled || quality !== ConnectionQuality.Lost || p === room.localParticipant || watching.has(p.identity)) return;
      const them = p as RemoteParticipant;
      const stop = () => { window.clearInterval(watching.get(p.identity)); watching.delete(p.identity); if (lost.delete(p.identity) && !cancelled) snapshot(); };
      let before = -1;
      watching.set(p.identity, window.setInterval(() => {
        if (room.remoteParticipants.get(p.identity) !== them) { stop(); return; }
        void bytesFrom(them).then((now) => {
          if (cancelled || !watching.has(p.identity)) return;
          const arriving = before >= 0 && now > before;
          const quiet = before >= 0 && now === before;
          before = now;
          if (arriving && lost.has(p.identity)) { lost.delete(p.identity); snapshot(); }
          if (them.connectionQuality !== ConnectionQuality.Lost) { stop(); return; }
          if (quiet && !lost.has(p.identity)) { lost.add(p.identity); snapshot(); }
        });
      }, 500));
    };

    const snapshot = () => {
      const next: StageTile[] = [];
      room.remoteParticipants.forEach((p: RemoteParticipant) => {
        // Never receive anyone backstage or in the green room (PM for Andrew, 19 Dec): with auto-subscribe a viewer's
        // browser was sent their mic too, silent here but there for anyone with dev tools. The guest's own page also
        // refuses them at the SFU (room/backstageGuard.ts). Everyone else stays subscribed, so a scene switch is instant.
        const wanted = !isOffStage(p.attributes);
        p.trackPublications.forEach((pub: RemoteTrackPublication) => {
          if (pub.isDesired !== wanted) pub.setSubscribed(wanted);
        });
        if (!wanted || (pickRef.current ? !pickRef.current(p.attributes ?? {}) : (p.attributes?.state ?? "") !== "On stage")) return;
        // A camera switched off still has a track; it just sends black.
        const { last: video, camera, screen } = videosOf<RemoteTrack>(p.trackPublications.values());
        let audio: RemoteTrack | null = null;
        let shareAudio: RemoteTrack | null = null;
        p.trackPublications.forEach((pub: RemoteTrackPublication) => {
          if (!pub.track) return;
          // Their mic is their voice; a shared tab's sound is its own track, so it can't take the voice's place.
          if (pub.kind === Track.Kind.Audio) { if (pub.source === Track.Source.ScreenShareAudio) shareAudio = pub.track; else audio = pub.track; }
        });
        next.push({
          identity: p.identity,
          name: p.name || p.identity,
          displayTitle: p.attributes?.displayTitle || "",
          photoUrl: p.attributes?.photoUrl || "",
          host: p.attributes?.role === "studio-host",
          ...(splitScreen ? { video: camera, screen } : { video }), audio, shareAudio, speaking: p.isSpeaking,
          hideName: p.attributes?.showName === "0",
          pinned: p.attributes?.role === "guest" && p.attributes?.stage === "on",
          since: Number(p.attributes?.onStageAt) || p.joinedAt?.getTime() || undefined,
          // The avatar renders on green — that is the right output for a
          // source meant to be composited, not a shortcoming. It gets keyed
          // here so she sits on our stage instead of a wall of green.
          keyed: p.attributes?.avatar === "1",
          ...(lost.has(p.identity) ? { lost: true } : {}),
          ...(isKeptShare(p.identity) ? { shareKey: p.getTrackPublication(Track.Source.ScreenShare)?.trackName } : {}),
        });
      });
      next.sort((a, b) => a.identity.localeCompare(b.identity));
      setTiles(next);
    };
    snapRef.current = snapshot;

    room
      .on(RoomEvent.ParticipantConnected, snapshot)
      .on(RoomEvent.ParticipantDisconnected, snapshot)
      .on(RoomEvent.TrackPublished, snapshot)
      .on(RoomEvent.TrackUnpublished, snapshot)
      .on(RoomEvent.TrackSubscribed, snapshot)
      .on(RoomEvent.TrackUnsubscribed, snapshot)
      .on(RoomEvent.TrackMuted, snapshot)
      .on(RoomEvent.TrackUnmuted, snapshot)
      .on(RoomEvent.ParticipantAttributesChanged, snapshot)
      .on(RoomEvent.ParticipantNameChanged, snapshot)
      .on(RoomEvent.ActiveSpeakersChanged, snapshot)
      .on(RoomEvent.ConnectionQualityChanged, watchLost)
      .on(RoomEvent.RoomMetadataChanged, readMeta)
      .on(RoomEvent.DataReceived, (payload: Uint8Array, p, _k, topic?: string) => {
        // An interim line replaces the one before it until the final one; a blank one clears it. Only the room's
        // captioner may set it: a line from anyone else the page can see is dropped. A line with no sender is kept, since
        // the captioner joins hidden (fromCaptioner).
        const c = readCaption(payload, topic);
        if (c !== undefined && fromCaptioner(p, room.name)) setCaption(c);
      })
      .on(RoomEvent.Disconnected, () => {
        if (cancelled) return;
        setConnected(false);
        if (!rejoins) return;
        // Nobody in the picture we can still see is really there: don't film their last frame.
        setTiles([]);
        again = window.setTimeout(join, 1000);
      });

    // My Studio's recorder comes back by itself when its connection is lost for good or the room closed and opened again
    // (23 Dec): LiveKit doesn't reload the page, so it would film an empty stage while the show went on in the room.
    const rejoins = forRecording && splitScreen;
    let again: number | undefined;
    let been = false;
    let tries = 0;
    const join = () => {
      if (cancelled) return;
      void room
        .connect(url, token, { autoSubscribe: false })
        .then(() => {
          if (cancelled) return;
          been = true;
          tries = 0;
          readMeta(room.metadata);
          snapshot();
          setConnected(true);
        })
        .catch(() => {
          if (cancelled) return;
          if (been && rejoins) { again = window.setTimeout(join, Math.min(10_000, 1000 * 2 ** tries++)); return; }
          setFailed(true);
        });
    };
    join();

    return () => {
      cancelled = true;
      window.clearTimeout(again);
      watching.forEach((t) => window.clearInterval(t));
      void room.disconnect();
      roomRef.current = null;
    };
  }, [url, token]);

  // A viewer arrives muted (browsers demand it) and unmutes with a tap.
  useEffect(() => {
    const room = roomRef.current;
    if (room && connected && !muted) void room.startAudio().catch(() => {});
  }, [muted, connected]);

  return { tiles, meta, connected, failed, caption };
}

/**
 * A YouTube link is what people actually have, so play it rather than refusing
 * it. Autoplay with sound is at the browser's discretion, which is why an
 * uploaded file is still the safer choice for a real emergency.
 */
export function youtubeId(url: string): string | null {
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|live\/|shorts\/))([A-Za-z0-9_-]{6,})/i);
  return m ? m[1] : null;
}

function gridFor(n: number): string {
  if (n <= 1) return "grid-cols-1";
  if (n <= 4) return "grid-cols-2";
  return "grid-cols-3";
}

/** The box a camera sits in, sized off its cell (a size container). */
function fitBox(fit: string | undefined): CSSProperties {
  if (fit === "full") return { width: "100%", height: "100%" };
  if (fit === "square") return { width: "min(100%, 100cqh)", aspectRatio: "1 / 1" };
  return { width: "min(100%, calc(100cqh * 16 / 9))", aspectRatio: "16 / 9" };
}

/**
 * One leveler for the broadcast (only on the recorder's page, which sets
 * window.__mvBroadcast): evens the voices out, lifts them about 15 dB, and a
 * limiter keeps the loud ones from clipping. Viewers' own pages play as is.
 */
let leveler: { ctx: AudioContext; input: AudioNode } | null | undefined;
function broadcastLeveler(): { ctx: AudioContext; input: AudioNode } | null {
  if (leveler !== undefined) return leveler;
  if (typeof window === "undefined" || !(window as unknown as { __mvBroadcast?: boolean }).__mvBroadcast) return (leveler = null);
  try {
    const ctx = new AudioContext();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -38; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.25;
    const gain = ctx.createGain();
    gain.gain.value = 0.85; // LiveOne measured -9 LUFS at 1.7 with AGC on guest mics; aiming near -16
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -9; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.001; limit.release.value = 0.1;
    comp.connect(gain); gain.connect(limit); limit.connect(ctx.destination);
    void ctx.resume().catch(() => {});
    leveler = { ctx, input: comp };
    (window as unknown as { __mvLeveler?: unknown }).__mvLeveler = { ctx, sources: 0, out: limit };
  } catch { leveler = null; }
  return leveler;
}

/**
 * Studio v3 name tags: the creator's chosen style. Only the creator's studio provides it; without
 * a provider (the Radio, the event studio) names draw exactly as they always have.
 */
export type NameTagStyle = { style?: "bar" | "pill" | "block" | "plain"; show?: boolean; size?: "s" | "m" | "l"; font?: string; color?: string };
export const NameTagContext = createContext<NameTagStyle | null>(null);

function StyledNameTag({ tile, tag }: { tile: StageTile; tag: NameTagStyle }) {
  const color = /^#[0-9a-f]{6}$/i.test(tag.color ?? "") ? (tag.color as string) : "#F0A71F";
  const scale = tag.size === "s" ? 0.85 : tag.size === "l" ? 1.25 : 1;
  const font = tag.font ? { fontFamily: `'${tag.font}', 'Inter', sans-serif` } : HEADLINE_FONT;
  const title = tile.displayTitle ? <p className="truncate whitespace-nowrap text-[0.72em] leading-tight opacity-90" style={font}>{tile.displayTitle}</p> : null;
  const name = <p className="truncate whitespace-nowrap font-bold leading-tight" style={font}>{tile.name}</p>;
  const body =
    tag.style === "pill" ? (
      <div className="rounded-full px-[0.9em] py-[0.3em] text-[#0a1633] shadow-lg" style={{ background: color }}>{name}</div>
    ) : tag.style === "block" ? (
      <div className="bg-[#0a1633] px-[0.7em] py-[0.35em] uppercase tracking-wider text-white shadow-lg">{name}{title && <div style={{ color }}>{title}</div>}</div>
    ) : tag.style === "plain" ? (
      <div className="text-white [text-shadow:0_1px_4px_rgba(0,0,0,0.85)]">{name}{title}</div>
    ) : (
      <div className="flex items-stretch overflow-hidden rounded-md shadow-lg">
        <div className="w-[0.22em] shrink-0" style={{ background: color }} />
        <div className="min-w-0 bg-white px-[0.6em] py-[0.3em] text-[#0a1633]">{name}{title && <div className="text-[#475467]">{title}</div>}</div>
      </div>
    );
  return (
    <div className="absolute bottom-0 left-0 max-w-[85%]" style={{ padding: "0 0 clamp(4px, 2.6cqh, 16px) clamp(4px, 1.8cqw, 16px)", fontSize: `calc(clamp(10px, 3.6cqh, 18px) * ${scale})` }} data-testid="stage-name-tag">
      {body}
    </div>
  );
}

export function Tile({ tile, muted, namePos = "bottom", fit, contain = false, flat = false, cover = false, bare = false, grip = false }: { tile: StageTile; muted: boolean; /** The swap grip, on the producer console only (never in anything recorded or streamed). */ grip?: boolean; namePos?: "bottom" | "top" | "none"; fit?: string; contain?: boolean; flat?: boolean; cover?: boolean; bare?: boolean }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const nameTag = useContext(NameTagContext);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [portrait, setPortrait] = useState(false);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !tile.video) return;
    tile.video.attach(el);
    return () => {
      tile.video?.detach(el);
    };
  }, [tile.video]);

  // Keying the avatar's green out, frame by frame.
  //
  // Done on a canvas rather than with a CSS blend, because a blend cannot
  // produce real transparency — it can only darken or lighten, which leaves a
  // green cast on her hair and a hard edge everywhere else. Comparing green
  // against the other two channels drops the background and keeps skin, which
  // is also green-ish in absolute terms and would vanish under a naive
  // threshold.
  useEffect(() => {
    if (!tile.keyed) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const w = video.videoWidth, h = video.videoHeight;
      if (!w || !h) return;
      // Half resolution: this runs every frame and she is one tile in a grid,
      // not the thing anyone is squinting at.
      // 640 wide always: the recorder's browser has no graphics card, and a
      // full-size key every frame made her picture trail her voice.
      const cw = Math.min(w, 640), ch = Math.round((cw / w) * h);
      if (canvas.width !== cw) { canvas.width = cw; canvas.height = ch; }
      ctx.drawImage(video, 0, 0, cw, ch);
      const frame = ctx.getImageData(0, 0, cw, ch);
      const d = frame.data;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        // Green well ahead of both neighbours, and bright enough to be the
        // backdrop rather than a shadow on it.
        if (g > 90 && g > r * 1.35 && g > b * 1.35) {
          d[i + 3] = 0;
        } else if (g > r * 1.1 && g > b * 1.1) {
          // The spill fringe: keep the pixel, pull the green back toward its
          // neighbours so she has no lime halo.
          d[i + 1] = Math.max(r, b);
        }
      }
      ctx.putImageData(frame, 0, 0);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [tile.keyed, tile.video]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !tile.audio) return;
    // The broadcast's copy runs every voice through one leveler, so a quiet
    // mic still reaches broadcast loudness (5 Oct: LiveOne measured -35 LU).
    // The element stays attached but silent: Chrome only feeds a remote track
    // into Web Audio while an element is playing it.
    const lv = broadcastLeveler();
    // A muted stage (the host's own preview in the studio) never plays a voice. LiveKit's attach()
    // turns the element's mute back off, so it isn't attached at all: before 21 Nov the host heard
    // everyone twice, themselves included, a moment late (Andrew: "I'm getting feedback horribly").
    if (muted && !lv) return;
    tile.audio.attach(el);
    let src: MediaStreamAudioSourceNode | null = null;
    if (lv && tile.audio.mediaStreamTrack) {
      try {
        src = lv.ctx.createMediaStreamSource(new MediaStream([tile.audio.mediaStreamTrack]));
        src.connect(lv.input);
        // Volume, not mute: the track's attach (and React's muted prop) can
        // turn mute back off, and then every voice would play twice.
        el.volume = 0;
        el.muted = true;
        const dbg = (window as unknown as { __mvLeveler?: { sources: number } }).__mvLeveler;
        if (dbg) dbg.sources += 1;
      } catch (err) { src = null; (window as unknown as { __mvLevelerErr?: string }).__mvLevelerErr = String(err); }
    }
    return () => {
      try { src?.disconnect(); } catch { /* gone */ }
      tile.audio?.detach(el);
    };
  }, [tile.audio, muted]);

  return (
    // Every face gets the same box — filling the cell, 16:9 or square, as the
    // studio is set — so a laptop's 4:3 camera and a webcam's 16:9 sit side
    // by side at one size. The box sizes off the cell, not off the video.
    <div className="relative flex min-h-0 min-w-0 items-center justify-center [container-type:size]">
    <div
      className={bare ? "relative overflow-hidden" : `relative overflow-hidden bg-[#04102b] ${flat ? "" : "rounded-xl"} ${
        tile.speaking ? "ring-4 ring-inset ring-[#F0A71F]" : flat ? "" : "ring-1 ring-white/10"
      }`}
      style={fitBox(fit)}
    >
      {/* Drag onto someone to swap: the grip always shows (Andrew, 18 Dec: "always show the drag and drop icon"). */}
      {grip && (
        <span className="pointer-events-none absolute left-1.5 top-1.5 z-10 flex h-6 w-5 items-center justify-center rounded-md bg-black/45 text-white/75" aria-hidden data-testid={`stage-grip-${tile.identity}`}>
          <GripVertical className="h-3.5 w-3.5" />
        </span>
      )}
      {/* Cover, weighted to the top third where the face is: a 4:3 camera
          loses a sliver of desk and ceiling, not the top of anyone's head.
          A phone held upright would lose half of itself that way, so a
          portrait feed is letterboxed instead. */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        onLoadedMetadata={(e) => setPortrait(e.currentTarget.videoHeight > e.currentTarget.videoWidth)}
        onResize={(e) => setPortrait(e.currentTarget.videoHeight > e.currentTarget.videoWidth)}
        className={`h-full w-full ${cover ? "object-cover object-[50%_22%]" : portrait || contain ? "object-contain" : "object-cover object-[50%_30%]"} ${tile.keyed ? "invisible absolute" : ""}`}

      />
      {tile.keyed && <canvas ref={canvasRef} className={`h-full w-full ${bare ? "object-contain object-bottom" : cover ? "object-cover object-[50%_18%]" : "object-contain"}`} />}
      <audio ref={audioRef} autoPlay muted={muted || Boolean(broadcastLeveler())} />

      {/* Camera off: their picture, large and centred, over a soft wash of
          itself — never a black box. Initials when there is no picture. */}
      {!tile.video && (
        <div className="absolute inset-0 flex items-center justify-center overflow-hidden bg-[#053877]" data-testid="stage-tile-placeholder">
          {tile.photoUrl && tile.photoFill ? (
            <img src={tile.photoUrl} alt="" className="absolute inset-0 h-full w-full object-cover object-[50%_25%]" data-testid="stage-tile-photo" />
          ) : tile.photoUrl ? (
            <>
              <img src={tile.photoUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-2xl" />
              <img src={tile.photoUrl} alt="" className="relative h-[46%] w-auto max-w-[70%] rounded-full object-cover shadow-2xl ring-4 ring-white/20" style={{ aspectRatio: "1 / 1" }} />
            </>
          ) : (
            <span className="text-5xl font-bold text-white/80" style={HEADLINE_FONT}>
              {tile.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
            </span>
          )}
        </div>
      )}

      {/* The one name on screen: each person's own, bottom left of their
          frame, as they typed it in the green room, with their title under
          it. Sized to the frame, so it reads the same big or small. */}
      {nameTag ? (nameTag.show !== false && namePos !== "none" && !tile.hideName && <StyledNameTag tile={tile} tag={nameTag} />) : (
      <div
        className={`absolute bottom-0 left-0 max-w-[85%] ${namePos === "none" || tile.hideName ? "hidden" : ""}`}
        style={{ padding: "0 0 clamp(4px, 2.6cqh, 16px) clamp(4px, 1.8cqw, 16px)", fontSize: "clamp(10px, 3.6cqh, 18px)" }}
        data-testid="stage-name-tag"
      >
        <div className="flex items-stretch overflow-hidden rounded-md shadow-lg">
          <div className="w-[0.22em] shrink-0 bg-[#F0A71F]" />
          <div className="min-w-0 bg-[#000741]/90 px-[0.6em] py-[0.3em] backdrop-blur-sm">
            <p className="truncate whitespace-nowrap font-bold leading-tight text-white" style={HEADLINE_FONT}>
              {tile.name}
            </p>
            {tile.displayTitle && (
              <p className="truncate whitespace-nowrap text-[0.72em] leading-tight text-[#F0A71F]" style={HEADLINE_FONT}>
                {tile.displayTitle}
              </p>
            )}
          </div>
        </div>
      </div>
      )}
    </div>
    </div>
  );
}

/** People who are heard but not drawn (a full-frame card or clip, or more people than the scene shows). */
export function HiddenVoices({ tiles, muted }: { tiles: StageTile[]; muted: boolean }) {
  if (!tiles.length) return null;
  return <div className="hidden" aria-hidden="true">{tiles.map((t) => <Tile key={t.identity} tile={t} muted={muted} namePos="none" />)}</div>;
}

/**
 * How the people on stage share the frame — Restream's six. Guests first and
 * hosts last, so the guest is the main picture and the host sits on the
 * right or in the inset. Anyone a layout has no room for is still heard:
 * their tile renders out of sight for the sound.
 */
function StageLayout({
  tiles: raw,
  layout,
  muted,
  order,
  onReorder,
}: {
  tiles: StageTile[];
  layout?: string;
  fit?: string;
  muted: boolean;
  order?: string;
  onReorder?: (identities: string[]) => void;
}) {
  // The producer's arrangement first; anyone it doesn't mention falls in
  // after, guests before hosts.
  const pref = (order ?? "").split(",").filter(Boolean);
  const rank = (t: StageTile) => { const i = pref.indexOf(t.identity); return i < 0 ? 1e6 : i; };
  const tiles = [...raw].sort((a, b) => rank(a) - rank(b) || Number(!!a.host) - Number(!!b.host) || a.identity.localeCompare(b.identity));
  const n = tiles.length;
  const tag = "bottom" as const;
  const [main, ...rest] = tiles;
  // Drag one person onto another to swap them — the guest into the small
  // frame and the host into the big one, say. Console only.
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const dnd = (t: StageTile) =>
    onReorder
      ? {
          draggable: true,
          onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData("text/plain", t.identity); e.dataTransfer.effectAllowed = "move"; setDragging(t.identity); },
          onDragEnd: () => { setDragging(null); setOver(null); },
          onDragOver: (e: React.DragEvent) => { if (dragging && dragging !== t.identity) { e.preventDefault(); setOver(t.identity); } },
          onDragLeave: () => setOver((v) => (v === t.identity ? null : v)),
          onDrop: (e: React.DragEvent) => {
            e.preventDefault();
            const from = e.dataTransfer.getData("text/plain") || dragging;
            setDragging(null); setOver(null);
            if (!from || from === t.identity) return;
            const ids = tiles.map((x) => x.identity);
            const a = ids.indexOf(from), b = ids.indexOf(t.identity);
            if (a < 0 || b < 0) return;
            [ids[a], ids[b]] = [ids[b], ids[a]];
            onReorder(ids);
          },
          title: "Drag onto someone to swap places",
        }
      : {};
  const dragCls = (t: StageTile) =>
    onReorder ? `cursor-grab active:cursor-grabbing ${over === t.identity ? "outline outline-4 outline-offset-[-4px] outline-[#3B82F6] rounded-xl" : ""} ${dragging === t.identity ? "opacity-60" : ""}` : "";
  const box = (style: CSSProperties, t: StageTile, opts: { contain?: boolean; flat?: boolean; small?: boolean } = {}) => (
    <div key={t.identity} className={`absolute grid ${dragCls(t)}`} style={style} {...dnd(t)}>
      <Tile tile={t} grip={!!onReorder} muted={muted} namePos={tag} fit="full" contain={opts.contain} flat={opts.flat} />
    </div>
  );
  const column = (list: StageTile[], left: number, width: number, top: number, bottom: number, gap: number) => {
    const h = (100 - top - bottom - gap * (list.length - 1)) / Math.max(1, list.length);
    return list.map((t, i) => box({ left: `${left}%`, width: `${width}%`, top: `${top + i * (h + gap)}%`, height: `${h}%` }, t, { small: true }));
  };
  const L = layout || "contain";

  // One person: they fill the frame whatever the layout, as Restream does.
  if (n === 1) {
    const flat = L === "cover" || L === "pip";
    return <div className="relative h-full w-full">{box(flat ? { inset: 0 } : { left: "1.5%", right: "1.5%", top: "2.5%", bottom: "2.5%" }, main, { flat, contain: L === "contain" })}</div>;
  }

  if (L === "showtime") {
    // The guest large on the left; the next person overlapping from the right.
    const [second, ...others] = rest;
    return (
      <div className="relative h-full w-full">
        {box({ left: "1.2%", top: "2.2%", width: "62%", height: "95.6%" }, main)}
        {box({ left: "58%", top: "27%", width: "30%", height: "43%", zIndex: 1 }, second, { small: true })}
        {others.length > 0 && column(others, 90, 8.8, 20, 20, 2)}
      </div>
    );
  }
  if (L === "cover") {
    // Edge to edge: every camera fills its share of the frame, no gaps.
    return (
      <div className={`relative grid h-full w-full ${n <= 2 ? "grid-cols-2" : n <= 4 ? "grid-cols-2 grid-rows-2" : "grid-cols-3 grid-rows-2"}`}>
        {tiles.map((t) => <div key={t.identity} className={`relative grid min-h-0 ${dragCls(t)}`} {...dnd(t)}><Tile tile={t} grip={!!onReorder} muted={muted} namePos={tag} fit="full" flat /></div>)}
      </div>
    );
  }
  if (L === "sidebar") {
    // The guest across three quarters; everyone else stacked in a tall column.
    return (
      <div className="relative h-full w-full">
        {box({ left: "1.2%", top: "2.2%", width: "72%", height: "95.6%" }, main)}
        {column(rest, 74.5, 24.3, 2.2, 2.2, 1.5)}
      </div>
    );
  }
  if (L === "pip") {
    // The guest full frame; the others small in the bottom-right corner.
    const inset = rest.slice(0, 3);
    return (
      <div className="relative h-full w-full">
        {box({ inset: 0 }, main, { flat: true })}
        {inset.map((t, i) => box({ right: `${1.5 + i * 16}%`, bottom: "2.5%", width: "14.5%", aspectRatio: "4 / 3", zIndex: 1 }, t, { small: true }))}
        {rest.length > 3 && <div className="hidden">{rest.slice(3).map((t) => <Tile key={t.identity} tile={t} muted={muted} namePos="none" />)}</div>}
      </div>
    );
  }
  if (L === "thumbnails") {
    // The guest in a big 16:9 box; the others as thumbnails down the right.
    return (
      <div className="relative h-full w-full">
        {box({ left: "1.2%", top: "10.5%", width: "76%", height: "79%" }, main)}
        {column(rest, 79.5, 16, rest.length === 1 ? 41 : 25, rest.length === 1 ? 41 : 25, 2)}
      </div>
    );
  }
  if (L === "row3") {
    // Three across, all the same size, in a row through the middle; a fourth
    // or more start a second row.
    return (
      <div className="relative grid h-full w-full grid-cols-3 content-center gap-3 p-4">
        {tiles.map((t) => <div key={t.identity} className={`relative grid aspect-video min-h-0 min-w-0 ${dragCls(t)}`} {...dnd(t)}><Tile tile={t} grip={!!onReorder} muted={muted} namePos={tag} fit="wide" contain /></div>)}
      </div>
    );
  }
  if (L === "ou1" || L === "ou2" || L === "ou3") {
    // Over/under: one on top, the others in a row below (1 over 1, 1 over 2,
    // 1 over 3). Every frame the same square, as big as two rows on a 16:9
    // stage allow: 47% of the height each.
    const k = L === "ou1" ? 1 : L === "ou2" ? 2 : 3;
    const below = rest.slice(0, k);
    const sh = 47, gapH = 2, top0 = (100 - sh * 2 - gapH) / 2;
    const sw = (sh * 9) / 16, gapW = (gapH * 9) / 16;
    const row = (list: StageTile[], y: number) => {
      const total = list.length * sw + (list.length - 1) * gapW;
      return list.map((t, i) => box({ left: `${50 - total / 2 + i * (sw + gapW)}%`, top: `${y}%`, width: `${sw}%`, height: `${sh}%` }, t));
    };
    return (
      <div className="relative h-full w-full">
        {main ? row([main], top0) : null}
        {row(below, top0 + sh + gapH)}
        {rest.length > k && <div className="hidden">{rest.slice(k).map((t) => <Tile key={t.identity} tile={t} muted={muted} namePos="none" />)}</div>}
      </div>
    );
  }
  if (L === "sq") {
    // Squares: everyone the same square in two rows (up to ten), as big as
    // fits: 47% of the height until a row runs out of width, then smaller.
    const all = tiles.slice(0, 10);
    const n = all.length;
    const topN = n <= 1 ? n : Math.floor(n / 2), botN = n - topN;
    const cols = Math.max(topN, botN, 1);
    const gapH = 2, gapW = (gapH * 9) / 16;
    const maxW = 96, fitW = (maxW - (cols - 1) * gapW) / cols;
    const sh = Math.min(n <= 1 ? 90 : 47, (fitW * 16) / 9), sw = (sh * 9) / 16;
    const rows = n <= 1 ? 1 : 2;
    const top0 = (100 - rows * sh - (rows - 1) * gapH) / 2;
    const row = (list: StageTile[], y: number) => {
      const total = list.length * sw + (list.length - 1) * gapW;
      return list.map((t, i) => box({ left: `${50 - total / 2 + i * (sw + gapW)}%`, top: `${y}%`, width: `${sw}%`, height: `${sh}%` }, t));
    };
    return (
      <div className="relative h-full w-full">
        {row(all.slice(0, topN), top0)}
        {botN > 0 && row(all.slice(topN), top0 + sh + gapH)}
        {tiles.length > 10 && <div className="hidden">{tiles.slice(10).map((t) => <Tile key={t.identity} tile={t} muted={muted} namePos="none" />)}</div>}
      </div>
    );
  }
  if (L === "grid4") {
    // Four squares: a 2 by 2 grid, every box the same size (an empty one stays empty).
    return (
      <div className="relative grid h-full w-full grid-cols-2 grid-rows-2 gap-3 p-4">
        {tiles.slice(0, 4).map((t) => <div key={t.identity} className={`relative grid min-h-0 min-w-0 ${dragCls(t)}`} {...dnd(t)}><Tile tile={t} grip={!!onReorder} muted={muted} namePos={tag} fit="wide" contain /></div>)}
        {tiles.length > 4 && <div className="hidden">{tiles.slice(4).map((t) => <Tile key={t.identity} tile={t} muted={muted} namePos="none" />)}</div>}
      </div>
    );
  }
  // Contain: side by side, each camera whole inside a 16:9 box, the background around them.
  return (
    <div className={`relative grid h-full w-full gap-3 p-4 ${gridFor(n)}`}>
      {tiles.map((t) => <div key={t.identity} className={`relative grid min-h-0 min-w-0 ${dragCls(t)}`} {...dnd(t)}><Tile tile={t} grip={!!onReorder} muted={muted} namePos={tag} fit="wide" contain /></div>)}
    </div>
  );
}

/** Everyone on stage in a column down the right, beside a clip. */
function PeopleColumn({ tiles: raw, muted, order }: { tiles: StageTile[]; muted: boolean; order?: string }) {
  const pref = (order ?? "").split(",").filter(Boolean);
  const rank = (t: StageTile) => { const i = pref.indexOf(t.identity); return i < 0 ? 1e6 : i; };
  const tiles = [...raw].sort((a, b) => rank(a) - rank(b) || Number(!!a.host) - Number(!!b.host) || a.identity.localeCompare(b.identity));
  const shown = tiles.slice(0, 4);
  const gap = 1.8;
  const h = Math.min(26, (79 - gap * (shown.length - 1)) / shown.length);
  const top = 50 - (h * shown.length + gap * (shown.length - 1)) / 2;
  return (
    <>
      {shown.map((t, i) => (
        <div key={t.identity} className="absolute grid" style={{ left: "79%", width: "19.8%", top: `${top + i * (h + gap)}%`, height: `${h}%` }}>
          <Tile tile={t} muted={muted} namePos="bottom" fit="full" />
        </div>
      ))}
      {tiles.length > 4 && <div className="hidden">{tiles.slice(4).map((t) => <Tile key={t.identity} tile={t} muted={muted} namePos="none" />)}</div>}
    </>
  );
}

/**
 * YouTube's player, told to talk back. With enablejsapi=1 the embed posts its
 * state to the page once we say we're listening, so a YouTube clip can end a
 * scene the way a file's own "ended" does — before, the page never heard, and
 * the stage sat on YouTube's end screen until someone pressed the next scene.
 * (No script tag needed: this is the same message channel the IFrame API uses.)
 */
function YouTubeFrame({ id, title, muted, loop, onEnded }: { id: string; title: string; muted: boolean; loop: boolean; onEnded?: () => void }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const ended = useRef(onEnded);
  ended.current = onEnded;
  useEffect(() => {
    if (loop) return;
    let fired = false;
    const hello = () => ref.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), "https://www.youtube.com");
    // The player may not be ready on the first hello; say it a few times.
    const t = window.setInterval(hello, 1000);
    const on = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow || !/(^|\.)youtube(-nocookie)?\.com$/.test(new URL(e.origin).hostname)) return;
      let d: { event?: string; info?: unknown } | null = null;
      try { d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch { return; }
      if (!d) return;
      window.clearInterval(t); // it heard us
      const state = d.event === "onStateChange" ? d.info : d.event === "infoDelivery" ? (d.info as { playerState?: number } | null)?.playerState : undefined;
      if (state === 0 && !fired) { fired = true; ended.current?.(); }
    };
    window.addEventListener("message", on);
    return () => { window.clearInterval(t); window.removeEventListener("message", on); };
  }, [id, loop]);
  const origin = typeof window !== "undefined" ? `&origin=${encodeURIComponent(window.location.origin)}` : "";
  return (
    <iframe
      ref={ref}
      title={title}
      src={`https://www.youtube.com/embed/${id}?autoplay=1&mute=${muted ? 1 : 0}&controls=0&modestbranding=1&rel=0&playsinline=1&enablejsapi=1${origin}${loop ? `&loop=1&playlist=${id}` : ""}`}
      allow="autoplay; encrypted-media; picture-in-picture"
      allowFullScreen
      className="h-full w-full border-0"
    />
  );
}

/** A clip, a slide or a sponsor card, filling the frame. */
/** A clip named as a loop ("We'll be right back (10s loop)") repeats on stage; everything else plays once. */
function stageLoops(label?: string): boolean {
  return /\([^()]*\bloop\)\s*$/i.test(label ?? "");
}

/** An audio-only episode (an MP3 a podcaster sent): played over their card, not a black frame. */
export function isAudioUrl(url: string): boolean {
  try {
    return /\.(mp3|m4a|aac|wav|ogg|opus)$/i.test(new URL(url, "https://x").pathname);
  } catch {
    return false;
  }
}

function AudioFrame({ url, name, show, photo, muted, onEnded }: { url: string; name?: string; show?: string; photo?: string; muted?: boolean; onEnded?: () => void }) {
  return (
    <div className="absolute inset-0 overflow-hidden bg-gradient-to-br from-[#000741] via-[#053877] to-[#06498f] text-white" style={{ containerType: "inline-size" }} data-testid="stage-audio">
      <audio src={url} autoPlay muted={muted} onEnded={onEnded} />
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center" style={{ gap: "2.2cqw", padding: "0 8cqw" }}>
        {photo ? (
          <img src={photo} alt="" className="rounded-full object-cover object-[50%_28%] ring-[0.45cqw] ring-[#F0A71F]/70" style={{ width: "20cqw", height: "20cqw" }} />
        ) : (
          <img src="/logo-wave.png?v=2" alt="" style={{ height: "8cqw" }} />
        )}
        {name && <p className="font-semibold leading-tight [text-wrap:balance]" style={{ ...HEADLINE_FONT, fontSize: "4.4cqw" }}>{name}</p>}
        {show && <p className="leading-snug text-white/75 [text-wrap:balance]" style={{ fontSize: "2.2cqw" }}>{show}</p>}
        {/* A live equalizer, not a gentle pulse: each bar on its own beat so the frame never looks frozen. */}
        <style>{`@keyframes stage-eq{0%,100%{transform:scaleY(.18)}50%{transform:scaleY(1)}}`}</style>
        <div className="flex items-center" style={{ gap: "0.45cqw", height: "7cqw" }} aria-hidden="true">
          {Array.from({ length: 21 }, (_, i) => (
            <span
              key={i}
              className="block h-full rounded-full bg-[#F0A71F]"
              style={{ width: "0.55cqw", transformOrigin: "center", opacity: 0.55 + ((i * 13) % 45) / 100, animation: `stage-eq ${0.55 + ((i * 7) % 9) / 12}s ease-in-out ${-((i * 0.37) % 1.3)}s infinite` }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function FullFrameMedia({
  url,
  kind,
  label,
  muted,
  loop = false,
  onEnded,
}: {
  url: string;
  kind: string;
  label?: string;
  muted: boolean;
  /** Standby holds the frame for hours, so its clip runs on repeat. A show's
      own episode does not — it ends when it ends. */
  loop?: boolean;
  /** The clip reached its end — a file's own event, or YouTube's player saying so. */
  onEnded?: () => void;
}) {
  const yt = youtubeId(url);
  return (
    <div className="absolute inset-0 bg-black">
      {kind === "image" ? (
        <img src={url} alt={label ?? ""} className="h-full w-full object-contain" />
      ) : yt ? (
        <YouTubeFrame id={yt} title={label || "On stage"} muted={muted} loop={loop} onEnded={onEnded} />
      ) : (
        // Keyed by its address: switching clips starts the new one from the top, every time.
        <video key={url} src={url} autoPlay playsInline loop={loop} muted={muted} onEnded={onEnded} className="h-full w-full object-contain" />
      )}
      {/* No caption over a clip or picture on air: viewers see the content, not our name for the file. */}
    </div>
  );
}


/** mm:ss, or h:mm:ss once there's an hour on the clock. */
export function clockText(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

/**
 * A break clock, filling the frame.
 *
 * The metadata carries the instant it reaches zero, not a number of seconds
 * left, so every viewer counts down against their own clock: nobody has to be
 * sent a tick, a late arrival joins at the right number, and a reconnect
 * doesn't restart it. It holds at 00:00 rather than cutting away — a stuck
 * zero reads as "they're running late", which is true, where an empty stage
 * reads as a fault.
 */
function CountdownFrame({ endsAt, label }: { endsAt: number; label?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, (endsAt - now) / 1000);
  const done = left <= 0;

  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center gap-6 bg-[#04102b]"
      style={{ background: "radial-gradient(120% 90% at 50% 0%, #0d2451 0%, #04102b 62%)" }}
      data-testid="stage-countdown"
    >
      <img src="/logo-wave.png?v=2" alt="" className="h-12 w-auto opacity-80 sm:h-16" />
      {label && (
        <p className="px-6 text-center text-lg font-semibold uppercase tracking-[0.22em] text-[#F0A71F] sm:text-xl">
          {label}
        </p>
      )}
      <p
        className={`text-[19vw] font-bold leading-none tabular-nums sm:text-[15vw] ${done ? "text-white/45" : "text-white"}`}
        style={HEADLINE_FONT}
      >
        {clockText(left)}
      </p>
      <p className="text-sm uppercase tracking-[0.3em] text-white/40">{done ? "Starting shortly" : "Back in"}</p>
    </div>
  );
}

/**
 * The podcaster's own show logo, small, bottom-left while they're on (Andrew, 23 Nov: "let's get that logo up in the
 * right-hand corner … It can be small", then "logo bottom left, using attached sample": the navy chip). Sized in cqw so
 * a 1080p broadcast and a console monitor look alike: about a tenth of the frame's height, never more than a fifth of
 * its width, inside the title-safe margin. `plate` is chosen from the logo when it's uploaded (server/showLogo.ts):
 * navy behind it unless its ink is too dark to read there, then a light chip; "none" for a picture with its own
 * background (cover art), which gets rounded corners.
 *
 * The bottom-left is where name tags and the lower third live, so the logo never sits on them: it measures what is
 * drawn in that corner of its frame (the nearest [data-stage-root]) and steps up to just above it, again whenever the
 * picture changes (someone joins, a lower third or captions come and go). Needs a container (container-type) on an
 * ancestor that is the frame.
 */
const CORNER_AVOID = '[data-testid="stage-name-tag"],[data-testid="stage-banner"],[data-testid="stage-captions"],[data-testid="stage-ticker"]';
export function ShowCorner({ url, plate, corner }: { url: string; plate?: string; corner?: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<() => void>(() => {});
  const [lift, setLift] = useState(0);
  // Hidden until it has measured once, so a recording never opens on a logo sitting on someone's name.
  const [placed, setPlaced] = useState(false);
  // It slides when it has to move later on, but never on the way in.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!placed) { setSettled(false); return; }
    const f = requestAnimationFrame(() => requestAnimationFrame(() => setSettled(true)));
    return () => cancelAnimationFrame(f);
  }, [placed]);
  const side = corner ?? "bottom-left";
  const bottom = side.startsWith("bottom");
  useEffect(() => {
    setPlaced(!bottom);
    const el = ref.current;
    if (!el || !url || !bottom) return;
    const root = (el.parentElement?.closest("[data-stage-root]") as HTMLElement | null) ?? el.offsetParent as HTMLElement | null;
    if (!root) { setPlaced(true); return; }
    const measure = () => {
      const fr = root.getBoundingClientRect();
      const me = el.getBoundingClientRect();
      if (!fr.width || !me.width || !el.querySelector("img")?.complete) return;
      const gap = fr.width * 0.008;
      const base = fr.width * 0.022;
      const left = me.left, right = me.right, h = me.height;
      const others = Array.from(root.querySelectorAll<HTMLElement>(CORNER_AVOID))
        .filter((o) => !el.contains(o))
        .map((o) => o.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0 && r.left < right + gap && r.right > left - gap);
      let b = base;
      for (let i = 0; i < 6; i++) {
        const top = fr.bottom - b - h, bot = fr.bottom - b;
        const hit = others.find((r) => r.top < bot + gap && r.bottom > top - gap);
        if (!hit) break;
        b = fr.bottom - hit.top + gap;
      }
      setLift((cur) => (Math.abs(cur - (b - base)) > 1 ? b - base : cur));
      setPlaced(true);
    };
    measureRef.current = measure;
    measure();
    // Again whenever the picture changes: a size change, someone joining (a new name tag), a lower third or captions.
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    let queued = 0;
    const mo = new MutationObserver(() => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; measure(); }); });
    mo.observe(root, { childList: true, subtree: true });
    const t = window.setInterval(measure, 1000);
    return () => { ro.disconnect(); mo.disconnect(); cancelAnimationFrame(queued); window.clearInterval(t); };
  }, [url, bottom]);
  if (!url) return null;
  const pos: CSSProperties = {
    [side.endsWith("left") ? "left" : "right"]: "2.6cqw",
    [bottom ? "bottom" : "top"]: bottom ? `calc(2.2cqw + ${Math.round(lift)}px)` : "2.2cqw",
    height: "5.2cqw",
    maxWidth: "20cqw",
    visibility: placed ? "visible" : "hidden",
    transition: settled ? "bottom 300ms ease" : "none",
  };
  const bare = plate === "none";
  const onLoad = () => measureRef.current();
  return (
    <div ref={ref} className={`pointer-events-none absolute z-30 flex ${side.endsWith("left") ? "justify-start" : "justify-end"}`} style={pos} data-testid="show-corner">
      {bare ? (
        <img src={url} alt="" onLoad={onLoad} className="h-full w-auto max-w-full object-contain shadow-[0_0.2cqw_0.8cqw_rgba(0,0,0,0.45)]" style={{ borderRadius: "0.6cqw" }} />
      ) : (
        <div
          className="flex h-full max-w-full items-center shadow-[0_0.2cqw_0.8cqw_rgba(0,0,0,0.35)]"
          style={{ padding: "0.7cqw 1cqw", borderRadius: "0.8cqw", background: plate === "light" ? "rgba(255,255,255,0.92)" : "rgba(0,7,65,0.9)" }}
        >
          <img src={url} alt="" onLoad={onLoad} className="h-full w-auto max-w-full object-contain" />
        </div>
      )}
    </div>
  );
}

const CORNER_CLASS: Record<string, string> = {
  "top-left": "left-[3%] top-[4%]",
  "top-right": "right-[3%] top-[4%]",
  "bottom-left": "left-[3%] bottom-[4%]",
  "bottom-right": "right-[3%] bottom-[4%]",
};

/**
 * The station mark, above everything. Sized as a share of the frame rather
 * than in pixels: the same studio is composited at 1080p for the broadcast and
 * at whatever width the watch page happens to be, and a 96px logo that looks
 * right in the console would be a postage stamp on the stream.
 */
export function LogoOverlay({ url, corner, size, plate }: { url: string; corner?: string; size?: number; plate?: string }) {
  if (!url) return null;
  if (plate) return <ShowCorner url={url} plate={plate} corner={corner} />;
  // 96px against a 1280-wide reference frame — the number the console shows.
  const pct = Math.min(40, Math.max(4, ((size ?? 96) / 1280) * 100));
  return (
    <div className={`pointer-events-none absolute z-20 ${CORNER_CLASS[corner ?? "top-right"] ?? CORNER_CLASS["top-right"]}`} style={{ width: `${pct}%` }}>
      <img src={url} alt="" className="h-auto w-full object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)]" data-testid="stage-logo" />
    </div>
  );
}

/**
 * The manual lower third: the title of the segment, the name of a caller, the
 * thing a producer types thirty seconds before it is needed.
 *
 * Drawn in the same hand as the per-tile name bar — gold rule, navy slab — so
 * one show does not look like two. Sized as a share of the frame for the same
 * reason the logo is: this is composited at 1080p and drawn in a console panel
 * a few hundred pixels wide.
 */
function BannerOverlay({ title, subtitle, lifted }: { title: string; subtitle: string; lifted: boolean }) {
  if (!title) return null;
  return (
    <div
      className={`pointer-events-none absolute left-[3%] z-20 max-w-[62%] ${lifted ? "bottom-[13%]" : "bottom-[7%]"}`}
      data-testid="stage-banner"
    >
      <div className="flex items-stretch overflow-hidden rounded-md shadow-[0_4px_20px_rgba(0,0,0,0.5)]">
        <div className="w-[6px] shrink-0 bg-[#F0A71F]" />
        <div className="min-w-0 bg-[#000741]/92 px-4 py-2 backdrop-blur-sm">
          <p className="truncate text-[clamp(0.95rem,2.1cqw,1.9rem)] font-bold leading-tight text-white" style={HEADLINE_FONT}>
            {title}
          </p>
          {subtitle && (
            <p className="truncate text-[clamp(0.7rem,1.35cqw,1.15rem)] leading-tight text-[#F0A71F]" style={HEADLINE_FONT}>
              {subtitle}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The crawl along the bottom edge.
 *
 * Duration scales with the length of the text so a long line does not sprint
 * past unreadably and a short one does not crawl — roughly a constant reading
 * speed either way. It stops moving entirely under prefers-reduced-motion,
 * where it simply sits and is still readable.
 */
export function TickerOverlay({ text }: { text: string }) {
  if (!text) return null;
  const seconds = Math.max(14, Math.round(text.length * 0.42));
  return (
    <div
      className="pointer-events-none absolute inset-x-0 bottom-0 z-20 overflow-hidden border-t border-[#F0A71F]/40 bg-[#000741]/92 py-[0.9%] backdrop-blur-sm"
      data-testid="stage-ticker"
    >
      {/* w-max, not a block: the element has to be as wide as its own text
          for translateX(-100%) to carry the whole line off the left edge.
          A block element is as wide as the frame, and the tail never leaves. */}
      <div
        className="w-max whitespace-nowrap text-[clamp(0.72rem,1.4cqw,1.25rem)] font-semibold tracking-wide text-white motion-reduce:!animate-none"
        style={{ animation: `stage-crawl ${seconds}s linear infinite`, willChange: "transform" }}
      >
        {/* The gap between passes, measured against the frame rather than the
            viewport — this is composited at 1080p and drawn again in a console
            panel a third that wide. */}
        <span className="px-[55cqw]">{text}</span>
      </div>
      <style>{`@keyframes stage-crawl{from{transform:translateX(0)}to{transform:translateX(-100%)}}`}</style>
    </div>
  );
}

/** The room the show appears to be in. Only ever visible where cameras aren't. */
function BackgroundLayer({ url }: { url: string }) {
  if (!url) return null;
  // A plain colour travels in the same field as #RRGGBB.
  if (/^#[0-9a-f]{6}$/i.test(url)) {
    return <div className="absolute inset-0" style={{ backgroundColor: url }} data-testid="stage-background" aria-hidden="true" />;
  }
  return (
    <div
      className="absolute inset-0 bg-cover bg-center"
      style={{ backgroundImage: `url(${JSON.stringify(url).slice(1, -1)})` }}
      data-testid="stage-background"
      aria-hidden="true"
    />
  );
}

/** Every lineup podcaster's photo, in slot order (Riccoh is the host, not a show). */
function useLineupFaces(): { hosts: SpotPerson[]; faces: string[] } {
  const [people, setPeople] = useState<{ hosts: SpotPerson[]; faces: string[] }>({ hosts: [], faces: [] });
  useEffect(() => {
    void fetch("/api/signups").then((r) => r.json()).then((j) => {
      const rows = (Array.isArray(j) ? j : j.signups ?? []) as { hostName: string; photoUrl: string; slotIndex: number }[];
      const by = (re: RegExp) => rows.find((r) => re.test(r.hostName));
      setPeople({
        hosts: [
          { name: "Amy Forsythe", photo: by(/amy forsythe/i)?.photoUrl ?? "" },
          { name: "Enrique Acosta Gonzalez", photo: by(/enrique/i)?.photoUrl ?? "" },
        ],
        faces: rows.filter((r) => r.photoUrl && !/riccoh/i.test(r.hostName)).sort((x, y) => x.slotIndex - y.slotIndex).map((r) => r.photoUrl),
      });
    }).catch(() => {});
  }, []);
  return people;
}

/** Four rows of lineup faces rolling across the frame, alternate rows the other way. */
function LineupRows({ faces, opacity = 0.62 }: { faces: string[]; opacity?: number }) {
  return (
    <div className="absolute inset-0 flex flex-col justify-center overflow-hidden" style={{ gap: "1.6cqw" }} aria-hidden="true">
      <style>{`@keyframes spot-lineup{from{transform:translateX(0)}to{transform:translateX(-50%)}}`}</style>
      {faces.length > 0 && [0, 1, 2, 3].map((r) => {
        const row = faces.map((_, i) => faces[(i + r * 7) % faces.length]);
        return (
          // Two copies end to end, moved by exactly one copy's width, so the loop never shows a seam.
          <div key={r} className="flex w-max" style={{ animation: `spot-lineup ${44 + r * 6}s linear ${-r * 9}s infinite ${r % 2 ? "reverse" : "normal"}` }}>
            {[...row, ...row].map((src, i) => (
              <img key={i} src={src} alt="" className="shrink-0 rounded-full object-cover object-[50%_28%]" style={{ width: "11.6cqw", height: "11.6cqw", marginRight: "1.6cqw", opacity }} />
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** The opening scene plays when the stage media is this address. */
export function isStartingUrl(url?: string): boolean {
  return /\/promo\/starting\b/.test(url ?? "");
}

/**
 * The opening of the day: every podcaster's face rolling past, and the welcome
 * over them. It holds as long as it is on air, so it can sit there while the
 * room fills.
 */
function StartingFrame() {
  const { faces } = useLineupFaces();
  const gold = "#F0A71F";
  return (
    <div className="absolute inset-0 overflow-hidden bg-[#04102b] text-white" style={{ containerType: "inline-size", fontFamily: "'Inter', sans-serif" }} data-testid="stage-starting">
      <LineupRows faces={faces} opacity={0.55} />
      <div className="absolute inset-0" style={{ background: "radial-gradient(62% 70% at 50% 50%, rgba(4,16,43,.95) 0%, rgba(4,16,43,.78) 55%, rgba(4,16,43,.4) 100%)" }} />
      <div className="absolute inset-0 flex flex-col items-center justify-center px-[6%] text-center">
        <img src="/nmpd-logo.png" alt="" className="drop-shadow-[0_0_3cqw_rgba(240,167,31,0.5)]" style={{ width: "15cqw", height: "15cqw" }} />
        <p className="mt-[2cqw] font-semibold text-white/85" style={{ ...HEADLINE_FONT, fontSize: "3cqw" }}>Welcome to</p>
        <p className="mt-[0.4cqw] font-bold leading-[1.02] tracking-tight [text-wrap:balance]" style={{ ...HEADLINE_FONT, fontSize: "6.6cqw" }}>National Military Podcast Day</p>
        <p className="mt-[1.6cqw] font-semibold" style={{ ...HEADLINE_FONT, fontSize: "2.6cqw", color: gold }}>The Podcast Marathon · Live · 7 AM to 11 PM Eastern</p>
      </div>
    </div>
  );
}

/** The 30-second MilitaryVoices brand spot plays when the stage media is this address. */
export function isSpotUrl(url?: string): boolean {
  return /\/promo\/spot\b/.test(url ?? "");
}

type SpotPerson = { name: string; photo: string };

/**
 * MilitaryVoices in 30 seconds, cinematic rather than a deck: full-bleed navy
 * with a gold glow and drifting light, one idea at a time in big sentence-case
 * type, nothing in a box. Scenes change on the beats of the read, measured
 * from the voice itself and sent in the room's metadata.
 */
function SpotFrame({ t0, beats }: { t0?: number; beats?: Record<string, number> }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 80);
    return () => clearInterval(id);
  }, []);
  const people = useLineupFaces();
  const t = t0 ? (now - t0) / 1000 : -1;
  // Sponsors only shows when a read gives it a beat.
  const b = { welcome: 0, day: 4, hosts: 11, shows: 17, grow: 24, sponsors: 9999, watch: 28, ...(beats ?? {}) };
  const order = ["welcome", "day", "hosts", "shows", "grow", "sponsors", "watch"] as const;
  type Beat = (typeof order)[number];
  const scene: Beat = t < 0 ? "welcome" : [...order].reverse().find((k) => t >= b[k]) ?? "welcome";
  const on = (k: Beat) => scene === k;
  const since = (k: Beat) => Math.max(0, t - b[k]);
  // Text sits in the left 60% where the presenter is laid over the right in the edit; wide scenes use the whole frame.
  const shot = (k: Beat, wide = false) =>
    `absolute inset-y-0 left-0 flex flex-col justify-center pl-[6%] ${wide ? "pr-[6%] w-full" : "w-[62%] pr-[2%]"} transition-all duration-[900ms] ease-out ${on(k) ? "opacity-100 translate-y-0" : "pointer-events-none opacity-0 translate-y-[1.5cqw]"}`;
  // Each scene has its own full-bleed photo, slowly pushing in, under a navy wash from the left.
  const bg = (k: Beat, src: string, pos = "center") => (
    <div key={k} className={`absolute inset-0 transition-opacity duration-[1100ms] ${on(k) ? "opacity-100" : "opacity-0"}`} aria-hidden="true">
      <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: pos, transform: `scale(${1.04 + Math.min(0.08, since(k) * 0.012)})`, transition: "transform 120ms linear" }} />
      <div className="absolute inset-0" style={{ background: "linear-gradient(90deg, #04102b 0%, rgba(4,16,43,.94) 42%, rgba(4,16,43,.62) 68%, rgba(4,16,43,.45) 100%)" }} />
    </div>
  );
  const gold = "#F0A71F";
  const eyebrow = (text: string) => (
    <p className="font-bold uppercase" style={{ color: gold, fontSize: "1.5cqw", letterSpacing: "0.22em" }}>{text}</p>
  );
  return (
    <div className="absolute inset-0 overflow-hidden bg-[#04102b] text-white" style={{ containerType: "inline-size", fontFamily: "'Inter', sans-serif" }} data-testid="stage-spot">
      <style>{`@keyframes spot-drift{from{transform:translateY(0)}to{transform:translateY(-120cqw)}}`}</style>
      {/* The home page's own header photos: podcasters at the mic. */}
      {bg("welcome", "/hero-3.jpg", "70% 50%")}
      {bg("day", "/hero-7.jpg", "40% 50%")}
      {bg("grow", "/hero-8.jpg", "85% 50%")}
      {bg("sponsors", "/hero-2.jpg", "60% 50%")}
      {bg("watch", "/hero-5.jpg", "50% 40%")}
      {/* Gold dust, always drifting up over everything. */}
      <div className="absolute inset-0" aria-hidden="true">
        {Array.from({ length: 30 }, (_, i) => (
          <span key={i} className="absolute rounded-full" style={{ background: gold, left: `${(i * 37) % 100}%`, top: `${100 + ((i * 53) % 60)}%`, width: `${0.14 + (i % 4) * 0.07}cqw`, height: `${0.14 + (i % 4) * 0.07}cqw`, opacity: 0.2 + (i % 5) * 0.08, animation: `spot-drift ${22 + (i % 7) * 4}s linear ${-(i * 1.7)}s infinite` }} />
        ))}
      </div>

      <div className={shot("welcome")}>
        <img src="/logo-lockup-dark.png?v=5" alt="MilitaryVoices.IO" style={{ width: "22cqw" }} />
        <p className="mt-[3cqw] font-bold leading-[1.02] tracking-tight" style={{ ...HEADLINE_FONT, fontSize: "6.2cqw" }}>
          Welcome to<br />MilitaryVoices
        </p>
        <p className="mt-[1.4cqw] font-semibold leading-snug" style={{ ...HEADLINE_FONT, fontSize: "3cqw", color: gold }}>Home of military and veteran stories</p>
      </div>

      <div className={shot("day")}>
        <div className="flex items-center" style={{ gap: "3cqw" }}>
          <img src="/nmpd-logo.png" alt="" className="shrink-0 drop-shadow-[0_0_3cqw_rgba(240,167,31,0.5)]" style={{ width: "17cqw", height: "17cqw" }} />
          <div className="min-w-0">
            {eyebrow("Monday · October 5")}
            <p className="mt-[0.8cqw] font-bold leading-[1.0] tracking-tight [text-wrap:balance]" style={{ ...HEADLINE_FONT, fontSize: "5.4cqw" }}>National Military Podcast Day</p>
          </div>
        </div>
        <p className="mt-[2.4cqw] max-w-[90%] leading-snug text-white/85 [text-wrap:balance]" style={{ fontSize: "2.3cqw" }}>
          Honoring veterans and service members who share their stories, <span style={{ color: gold }}>in their own words.</span>
        </p>
      </div>

      {/* The hosts fill the frame: Riccoh large on his gold plate, the co-hosts beside him at a size you can see. */}
      <div className={shot("hosts", true)}>
        <div className="flex items-center" style={{ gap: "4.5cqw" }}>
          {/* Riccoh as he is on the site: the Emmy portrait, tilted on a gold plate. */}
          <div className="relative shrink-0" style={{ width: "25cqw", height: "31cqw" }}>
            <div className="absolute inset-0 rounded-[1.8cqw]" style={{ background: gold, transform: "rotate(-3deg) translate(-0.7cqw, 0.5cqw)" }} />
            <img src="/riccoh-player.jpg" alt="" className="absolute inset-0 h-full w-full rounded-[1.6cqw] object-cover object-[50%_20%] shadow-2xl" />
          </div>
          <div className="min-w-0 flex-1">
            {eyebrow("Hosted by Emmy winner")}
            <p className="mt-[0.8cqw] font-bold leading-none tracking-tight" style={{ ...HEADLINE_FONT, fontSize: "7cqw" }}>Riccoh Player</p>
            <p className="mt-[0.6cqw] text-white/70" style={{ fontSize: "2.1cqw" }}>USMC, Retired</p>
            <div className="mt-[2cqw] flex" style={{ columnGap: "2.6cqw" }}>
              {[["33", "years in the Corps"], ["5", "combat tours"], ["1", "Emmy"]].map(([n, l], i) => (
                <p key={l} className="whitespace-nowrap transition-all duration-500" style={{ opacity: since("hosts") > 0.6 + i * 0.5 ? 1 : 0 }}>
                  <span className="font-bold" style={{ ...HEADLINE_FONT, fontSize: "3.6cqw", color: gold }}>{n}</span>{" "}
                  <span className="text-white/80" style={{ fontSize: "1.7cqw" }}>{l}</span>
                </p>
              ))}
            </div>
            <div className="mt-[2.8cqw] transition-opacity duration-700" style={{ opacity: since("hosts") > 2.2 ? 1 : 0 }}>
              <p className="font-bold uppercase" style={{ color: gold, fontSize: "1.5cqw", letterSpacing: "0.2em" }}>With co-hosts</p>
              <div className="mt-[1.2cqw] flex items-center" style={{ gap: "3.6cqw" }}>
                {people.hosts.map((h) => (
                  <div key={h.name} className="flex items-center" style={{ gap: "1.4cqw" }}>
                    {h.photo && <img src={h.photo} alt="" className="shrink-0 rounded-full object-cover object-[50%_28%]" style={{ width: "8cqw", height: "8cqw", boxShadow: `0 0 0 0.35cqw ${gold}` }} />}
                    <span className="font-bold leading-tight" style={{ ...HEADLINE_FONT, fontSize: "2.5cqw" }}>{h.name.split(" ")[0]}<br />{h.name.split(" ").slice(1).join(" ")}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* The lineup fills the whole frame, every face, rolling past in rows that run opposite ways. */}
      <div className={`absolute inset-0 transition-opacity duration-[900ms] ${on("shows") ? "opacity-100" : "opacity-0"}`} aria-hidden="true">
        <LineupRows faces={people.faces} />
        <div className="absolute inset-0" style={{ background: "radial-gradient(55% 60% at 30% 50%, rgba(4,16,43,.94) 0%, rgba(4,16,43,.7) 55%, rgba(4,16,43,.35) 100%)" }} />
      </div>
      <div className={shot("shows")}>
        <p className="font-bold leading-[1.04] tracking-tight [text-wrap:balance]" style={{ ...HEADLINE_FONT, fontSize: "6.4cqw" }}>A marathon of podcasters, streaming all day</p>
        <p className="mt-[1.8cqw] font-semibold" style={{ ...HEADLINE_FONT, fontSize: "3cqw", color: gold }}>Live · 7 AM to 11 PM Eastern</p>
      </div>

      {/* The bridge from the day to the service behind it. */}
      <div className={shot("grow", true)}>
        <p className="font-semibold text-white/80" style={{ ...HEADLINE_FONT, fontSize: "2.8cqw" }}>MilitaryVoices is the service behind it all</p>
        <p className="mt-[1.2cqw] max-w-[78%] font-bold leading-[1.04] tracking-tight [text-wrap:balance] transition-all duration-700" style={{ ...HEADLINE_FONT, fontSize: "6.4cqw", opacity: since("grow") > 0.8 ? 1 : 0, transform: `translateY(${since("grow") > 0.8 ? 0 : 1}cqw)` }}>
          Built for event planners and <span style={{ color: gold }}>organizations</span>
        </p>
      </div>

      <div className={shot("sponsors", true)}>
        {eyebrow("Sponsors")}
        <p className="mt-[1cqw] font-bold leading-[1.04] tracking-tight [text-wrap:balance]" style={{ ...HEADLINE_FONT, fontSize: "6.4cqw" }}>Shows that pay their way</p>
        <p className="mt-[1.8cqw] max-w-[62%] leading-snug text-white/85 [text-wrap:pretty]" style={{ fontSize: "2.4cqw" }}>
          A media kit for every creator, and sponsor links that <span style={{ color: gold }}>count every click.</span>
        </p>
      </div>

      {/* The close: an invitation to the day and where to watch it. */}
      <div className={shot("watch")}>
        <img src="/nmpd-logo.png" alt="" className="drop-shadow-[0_0_3cqw_rgba(240,167,31,0.5)]" style={{ width: "13cqw", height: "13cqw" }} />
        <p className="mt-[1.8cqw] font-bold leading-[1.06] tracking-tight [text-wrap:balance]" style={{ ...HEADLINE_FONT, fontSize: "4.4cqw" }}>
          Join us Monday, October 5, to celebrate
        </p>
        <p className="mt-[2cqw] font-semibold text-white/80" style={{ ...HEADLINE_FONT, fontSize: "2.4cqw" }}>Watch free at</p>
        <p className="whitespace-nowrap font-bold tracking-tight" style={{ ...HEADLINE_FONT, fontSize: "4.2cqw", color: gold }}>militaryvoices.io/watch</p>
      </div>
    </div>
  );
}

/** The stage plays our animated promo instead of a file when its media is this address. */
export function isPromoUrl(url?: string): boolean {
  return /\/promo\/nmpd\b/.test(url ?? "");
}

/**
 * National Military Podcast Day, in 30 seconds: the badge, then the day's
 * numbers landing one by one, timed to Alex's read. The clock starts when the
 * presenter steps on stage, so the beats meet her lines whenever she arrives.
 */
function PromoFrame({ started }: { started: boolean }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!started) { setT(0); return; }
    const t0 = Date.now();
    const id = setInterval(() => setT((Date.now() - t0) / 1000), 100);
    return () => clearInterval(id);
  }, [started]);
  const at = (s: number) => (started ? t >= s : s === 0);
  const pct = Math.round(Math.min(58, Math.max(0, (t - 19.5) * 40)));
  const beat = (on: boolean) => `transition-all duration-700 ease-out ${on ? "translate-y-0 opacity-100" : "translate-y-[1.5cqw] opacity-0"}`;
  return (
    <div className="absolute inset-0 overflow-hidden bg-gradient-to-br from-[#000741] via-[#053877] to-[#06498f] text-white" style={{ containerType: "inline-size" }} data-testid="stage-promo">
      <div className="absolute -right-[12%] -top-[30%] h-[80%] w-[50%] animate-pulse rounded-full bg-[#F0A71F]/[0.07]" aria-hidden="true" />
      <div className="absolute -bottom-[35%] -left-[10%] h-[70%] w-[45%] rounded-full bg-white/[0.04]" aria-hidden="true" />
      <div className="absolute inset-0 flex flex-col justify-center px-[7%]">
        <div className={`flex items-center ${beat(at(0))}`} style={{ gap: "2.4cqw" }}>
          <img src="/nmpd-logo.png" alt="" className={`shrink-0 transition-transform duration-1000 ${at(0.4) ? "rotate-0 scale-100" : "-rotate-12 scale-75"}`} style={{ width: "17cqw", height: "17cqw" }} />
          <div className="min-w-0">
            <p className="font-bold uppercase text-[#F0A71F]" style={{ fontSize: "1.7cqw", letterSpacing: "0.3em" }}>Monday · October 5</p>
            <p className="mt-[0.6cqw] font-black uppercase leading-[0.95] tracking-tight [text-wrap:balance]" style={{ ...HEADLINE_FONT, fontSize: "5.6cqw" }}>National Military Podcast Day</p>
          </div>
        </div>
        <div className="mt-[4cqw] grid grid-cols-3" style={{ gap: "2cqw" }}>
          {[
            { on: at(8), big: "26.2", small: "miles of stories" },
            { on: at(12), big: "30", small: "military & veteran shows, back to back" },
            { on: at(19), big: `${started ? pct : 58}%`, small: "of Americans listen to podcasts monthly" },
          ].map((x) => (
            <div key={x.small} className={`rounded-[1.4cqw] border border-white/15 bg-white/[0.07] px-[1.8cqw] py-[1.6cqw] ${beat(x.on)}`}>
              <p className="font-black tabular-nums text-[#F0A71F]" style={{ ...HEADLINE_FONT, fontSize: "5cqw", lineHeight: 1 }}>{x.big}</p>
              <p className="mt-[0.6cqw] text-white/80 [text-wrap:balance]" style={{ fontSize: "1.55cqw", lineHeight: 1.25 }}>{x.small}</p>
            </div>
          ))}
        </div>
        <div className={`mt-[3.4cqw] flex items-center ${beat(at(26))}`} style={{ gap: "1.6cqw" }}>
          <span className="rounded-full bg-[#F0A71F] px-[2cqw] py-[0.9cqw] font-black uppercase text-[#000741]" style={{ fontSize: "1.9cqw", letterSpacing: "0.08em" }}>Free · Watch live</span>
          <span className="font-bold" style={{ fontSize: "2.6cqw" }}>militaryvoices.io/watch</span>
        </div>
      </div>
      <p className="absolute bottom-[3%] right-[4%] text-white/45" style={{ fontSize: "1.1cqw" }}>Source: Edison Research, The Infinite Dial 2026</p>
    </div>
  );
}

/**
 * "We'll be right back": what the audience sees while a studio host sorts out
 * a problem (the OH SH#T! button). Today's badge and a line about the day, so
 * the pause still says what this is. Covers the stage, so no microphone on it
 * reaches the broadcast.
 */
function BrbFrame() {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#000741] via-[#053877] to-[#06498f] px-[6%] text-center text-white" style={{ containerType: "inline-size" }} data-testid="stage-brb">
      <div className="absolute -right-[10%] -top-[25%] h-[70%] w-[45%] rounded-full bg-white/[0.04]" aria-hidden="true" />
      <img src="/nmpd-logo.png" alt="National Military Podcast Day" className="relative" style={{ width: "18cqw", height: "18cqw" }} />
      <p className="relative mt-[2.5cqw] font-black uppercase tracking-tight" style={{ ...HEADLINE_FONT, fontSize: "6.4cqw", lineHeight: 1 }}>We'll be right back</p>
      <p className="relative mt-[1.6cqw] font-bold uppercase text-[#F0A71F]" style={{ fontSize: "1.9cqw", letterSpacing: "0.28em" }}>Today is National Military Podcast Day</p>
      <p className="relative mt-[1.2cqw] max-w-[70%] text-white/75 [text-wrap:balance]" style={{ fontSize: "1.8cqw" }}>26.2 miles of military and veteran stories, back to back. Free to watch at militaryvoices.io/watch</p>
    </div>
  );
}

/** A QR code drawn in the browser, so it works in the broadcast's headless page too. */
function StageQr({ url, size }: { url: string; size: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    void QRCode.toDataURL(url, { margin: 1, width: 600, color: { dark: "#000741", light: "#ffffff" } }).then(setSrc).catch(() => setSrc(""));
  }, [url]);
  return src ? <img src={src} alt="" className="block" style={{ width: size, height: size }} /> : <span className="block bg-white" style={{ width: size, height: size }} />;
}

const firstName = (n: string) => n.replace(/^(dr|mr|mrs|ms|sgt|sergeant major)\.?\s+(\(ret\.\)\s+)?/i, "").trim().split(/\s+/)[0] ?? n;

/**
 * Between two shows: thank you to the speaker who just finished, their face,
 * and a QR code to their page, so the audience can follow them before the
 * next show starts. The co-host at the desk and what's next along the bottom.
 * Sized in container units, so it reads the same in the console and on air.
 */
function ThanksSlide({ t, compact = false }: { t: StageThanks; compact?: boolean }) {
  // Sized against its own box (cqw), so beside a co-host it scales down with
  // the frame it has rather than overflowing it.
  const z = compact
    ? { eyebrow: "2.3cqw", photo: "21cqw", name: "6.2cqw", show: "2.9cqw", qr: "27cqw", follow: "2.5cqw", scan: "1.9cqw", label: "1.9cqw", line: "2.7cqw", face: "9cqw" }
    : { eyebrow: "1.7cqw", photo: "17cqw", name: "5.2cqw", show: "2.3cqw", qr: "19cqw", follow: "1.7cqw", scan: "1.25cqw", label: "1.15cqw", line: "1.9cqw", face: "6cqw" };
  // With the co-host on camera beside the slide, their name on it is said twice.
  const host = compact ? "" : t.deskName;
  return (
    <div className="absolute inset-0 overflow-hidden bg-gradient-to-br from-[#000741] via-[#053877] to-[#06498f] text-white" style={{ containerType: "inline-size" }} data-testid="stage-thanks">
      <div className="absolute -right-[10%] -top-[25%] h-[70%] w-[45%] rounded-full bg-white/[0.04]" aria-hidden="true" />
      <div className="absolute inset-x-0 top-[8%] bottom-[22%] flex items-center px-[7%]" style={{ gap: "5cqw" }}>
        <div className={`flex min-w-0 flex-1 ${compact ? "flex-col items-start" : "flex-col items-start"}`}>
          <p className="font-bold uppercase text-[#F0A71F]" style={{ fontSize: z.eyebrow, letterSpacing: "0.3em" }}>{t.kind === "upnext" ? "Coming up next" : "Thank you"}</p>
          <div className={`mt-[3%] flex ${compact ? "flex-col items-start" : "items-center"}`} style={{ gap: compact ? "2.4cqw" : "2.6cqw" }}>
            {t.photoUrl && (
              <span className="flex shrink-0">
                <img src={t.photoUrl} alt="" className="rounded-full object-cover object-[50%_28%] ring-[0.45cqw] ring-[#F0A71F]/70" style={{ width: z.photo, height: z.photo }} />
                {t.photo2Url && <img src={t.photo2Url} alt="" className="rounded-full object-cover object-[50%_28%] ring-[0.45cqw] ring-[#F0A71F]/70" style={{ width: z.photo, height: z.photo, marginLeft: "-4cqw" }} />}
              </span>
            )}
            <div className="min-w-0">
              <p className="font-semibold leading-[1.05] [text-wrap:balance]" style={{ ...HEADLINE_FONT, fontSize: z.name }}>{t.name}</p>
              {t.show && <p className="mt-[0.5em] leading-snug text-white/75 [text-wrap:balance]" style={{ fontSize: z.show }}>{t.show}</p>}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-center bg-white text-center shadow-2xl" style={{ borderRadius: "1.6cqw", padding: "1.4cqw" }}>
          <StageQr url={t.qrUrl} size={z.qr} />
          <p className="mt-[0.6em] font-bold text-[#000741]" style={{ fontSize: z.follow }}>Follow {firstName(t.name)}</p>
          <p className="text-[#053877]/70" style={{ fontSize: z.scan }}>Scan with your phone</p>
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-0 flex h-[18%] items-center justify-between border-t border-white/10 bg-black/25 px-[7%]" style={{ gap: "3cqw" }}>
        {host ? (
          <div className="flex min-w-0 items-center" style={{ gap: "1.4cqw" }}>
            {t.deskPhoto && <img src={t.deskPhoto} alt="" className="shrink-0 rounded-full object-cover object-[50%_28%] ring-[0.3cqw] ring-[#F0A71F]/70" style={{ width: z.face, height: z.face }} />}
            <div className="min-w-0">
              <p className="font-bold uppercase text-[#F0A71F]" style={{ fontSize: z.label, letterSpacing: "0.22em" }}>At the desk</p>
              <p className="truncate font-semibold" style={{ fontSize: z.line }}>{host}</p>
            </div>
          </div>
        ) : null}
        {t.next && (
          <div className={`min-w-0 ${host ? "text-right" : "flex-1 text-left"}`}>
            <p className="font-bold uppercase text-[#F0A71F]" style={{ fontSize: z.label, letterSpacing: "0.22em" }}>{t.nextLabel || "Up next"}</p>
            <p className="truncate text-white/85" style={{ fontSize: compact ? "2.3cqw" : "1.6cqw" }}>{t.next}</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** Whoever is on with the hand-off slide, stacked down the right. One co-host gets a big frame. */
function HandoffPeople({ tiles: raw, muted, order, cover = false }: { tiles: StageTile[]; muted: boolean; order?: string; cover?: boolean }) {
  const pref = (order ?? "").split(",").filter(Boolean);
  const rank = (t: StageTile) => { const i = pref.indexOf(t.identity); return i < 0 ? 1e6 : i; };
  const shown = [...raw].sort((a, b) => rank(a) - rank(b) || a.identity.localeCompare(b.identity)).slice(0, 3);
  const gap = 2;
  const h = (88 - gap * (shown.length - 1)) / shown.length;
  return (
    <>
      {shown.map((t, i) => (
        <div key={t.identity} className="absolute grid" style={{ left: "64.8%", width: "33.7%", top: `${6 + i * (h + gap)}%`, height: `${h}%` }}>
          <Tile tile={t} muted={muted} namePos="bottom" fit="full" cover={cover} />
        </div>
      ))}
    </>
  );
}

/** The frame itself: standby clip, break clock, played media, the stage, or a holding card. */
export function StageGrid({
  tiles,
  meta,
  muted = false,
  idleTitle,
  idleLine = "We'll be right back.",
  caption,
  onReorder,
  onMediaEnded,
}: {
  tiles: StageTile[];
  meta: RoomMeta;
  muted?: boolean;
  idleTitle?: string;
  /** Under the title while nobody is on: what a break says, unless the show hasn't started. */
  idleLine?: string;
  caption?: CaptionLine | null;
  /** Console only: drag people to swap places on stage. */
  onReorder?: (identities: string[]) => void;
  /** Console only: the stage clip finished, for scenes that move on by themselves. */
  onMediaEnded?: () => void;
}) {
  // Standby is the emergency, so it outranks anything chosen deliberately.
  // Before the event opens it plays the pre-event card instead, decided here
  // against the viewer's own clock — a server-side switch would have to be
  // pushed, and room metadata only changes when someone touches the studio.
  const standby = pickStandby(meta);
  const countdownEnds = meta.countdownEndsAtUtc ? Date.parse(meta.countdownEndsAtUtc) : NaN;
  // A name bar only names someone who is there. Over the empty holding card
  // it announced a person who was not on stage.
  // One name on screen per person, and it is theirs, on their own frame. The
  // scene's lower third is for moments with no cameras up — a sponsor clip,
  // a slide — so it only shows over media.
  const banner = tiles.length === 0 && meta.stageMediaPlaying && meta.stageMediaUrl ? (meta.bannerTitle ?? "").trim() : "";
  const ticker = (meta.tickerText ?? "").trim();

  const body =
    meta.fallbackPlaying && standby.url ? (
      <FullFrameMedia url={standby.url} kind="video" muted={muted} loop />
    ) : meta.brbOn ? (
      <BrbFrame />
    ) : Number.isFinite(countdownEnds) ? (
      <CountdownFrame endsAt={countdownEnds} label={meta.countdownLabel} />
    ) : meta.stageMediaPlaying && isStartingUrl(meta.stageMediaUrl) ? (
      <StartingFrame />
    ) : meta.stageMediaPlaying && isSpotUrl(meta.stageMediaUrl) ? (
      // The brand spot: full-bleed, the presenter cut out and standing on it.
      <>
        <SpotFrame t0={meta.spotT0} beats={meta.spotBeats} />
        {tiles[0] && !meta.spotHidePresenter && (
          <div className="absolute bottom-0 right-[3%] grid" style={{ width: "40%", height: "96%", transform: "scale(1.55)", transformOrigin: "50% 100%" }}>
            <Tile tile={tiles[0]} muted={muted} namePos="none" fit="full" bare />
          </div>
        )}
      </>
    ) : meta.stageMediaPlaying && isPromoUrl(meta.stageMediaUrl) ? (
      // The National Military Podcast Day promo: animated, with whoever's
      // presenting it (Alex) in a big frame beside it.
      <>
        <BackgroundLayer url={meta.backgroundUrl ?? ""} />
        {tiles.length === 0 ? (
          <PromoFrame started={false} />
        ) : (
          <>
            <div className="absolute overflow-hidden rounded-xl" style={{ left: "1.5%", top: "6%", width: "62%", height: "88%" }}>
              <PromoFrame started />
            </div>
            {/* The presenter fills their frame: Alex's feed is portrait, and letterboxed she was a figure in a dark box. */}
            <HandoffPeople tiles={tiles} muted={muted} order={meta.stageOrder} cover />
          </>
        )}
      </>
    ) : meta.stageMediaPlaying && meta.stageMediaUrl && meta.stageMediaPeople && tiles.length > 0 ? (
      // The clip and the people together, as Restream does it: the clip in a
      // big frame on the left, everyone on stage stacked down the right —
      // a host talking over a sponsor reel, or a podcaster over their slides.
      <>
        <BackgroundLayer url={meta.backgroundUrl ?? ""} />
        <div className="absolute overflow-hidden rounded-xl bg-black" style={{ left: "1.2%", top: "10.5%", width: "76%", height: "79%" }}>
          <FullFrameMedia loop={stageLoops(meta.stageMediaLabel)} url={meta.stageMediaUrl} kind={meta.stageMediaKind ?? "video"} muted={muted} onEnded={onMediaEnded} />
        </div>
        <PeopleColumn tiles={tiles} muted={muted} order={meta.stageOrder} />
      </>
    ) : meta.stageMediaPlaying && meta.stageMediaUrl && isAudioUrl(meta.stageMediaUrl) ? (
      <AudioFrame url={meta.stageMediaUrl} name={meta.stageCardName} show={meta.stageCardShow} photo={meta.stageCardPhoto} muted={muted} onEnded={onMediaEnded} />
    ) : meta.stageMediaPlaying && meta.stageMediaUrl ? (
      <FullFrameMedia
        url={meta.stageMediaUrl}
        kind={meta.stageMediaKind ?? "video"}
        label={meta.stageMediaLabel}
        muted={muted}
        loop={stageLoops(meta.stageMediaLabel)}
        onEnded={onMediaEnded}
      />
    ) : meta.stageThanks ? (
      // The desk hand-off: the slide fills the frame until the co-host adds
      // themselves, then shares it with them, the slide left and they right.
      <>
        <BackgroundLayer url={meta.backgroundUrl ?? ""} />
        {tiles.length === 0 ? (
          <ThanksSlide t={meta.stageThanks} />
        ) : (
          <>
            <div className="absolute overflow-hidden rounded-xl" style={{ left: "1.5%", top: "6%", width: "62%", height: "88%" }}>
              <ThanksSlide t={meta.stageThanks} compact />
            </div>
            <HandoffPeople tiles={tiles} muted={muted} order={meta.stageOrder} />
          </>
        )}
      </>
    ) : tiles.length === 0 ? (
      <div className="relative flex h-full w-full flex-col items-center justify-center gap-[min(1.25rem,3cqw)] px-6 text-center">
        {/* The holding card gets the background too. Without it, a producer
            setting one up in an empty studio — which is exactly when you set
            one up — sees no change at all. */}
        <BackgroundLayer url={meta.backgroundUrl ?? ""} />
        <div className={`absolute inset-0 ${/^#[0-9a-f]{6}$/i.test(meta.backgroundUrl ?? "") ? "bg-[#04102b]/25" : "bg-[#04102b]/70"}`} aria-hidden="true" />
        {meta.stageCardName ? (
          /* A scene for a show, with nobody on stage yet: the producer has
             cut to them and they are on their way. Their face and the show,
             so the room and the audience know who is next. */
          <>
            <p className="relative text-xs font-bold uppercase tracking-[0.3em] text-[#F0A71F]" data-testid="stage-coming-up">{meta.stageCardShow?.startsWith("Co-host") ? "At the desk" : "Coming up next"}</p>
            {meta.stageCardPhoto ? (
              <span className="relative flex">
                <img src={meta.stageCardPhoto} alt="" className="h-36 w-36 rounded-full object-cover object-[50%_28%] ring-4 ring-[#F0A71F]/60 sm:h-44 sm:w-44" />
                {meta.stageCardPhoto2 && <img src={meta.stageCardPhoto2} alt="" className="-ml-6 h-36 w-36 rounded-full object-cover object-[50%_28%] ring-4 ring-[#F0A71F]/60 sm:-ml-8 sm:h-44 sm:w-44" />}
              </span>
            ) : (
              <img src="/logo-wave.png?v=2" alt="" className="relative h-20 w-auto opacity-90" />
            )}
            <div className="relative">
              <p className="text-2xl font-semibold text-white sm:text-4xl" style={HEADLINE_FONT}>{meta.stageCardName}</p>
              {meta.stageCardShow && <p className="mt-1 text-base text-white/70 sm:text-lg">{meta.stageCardShow}</p>}
              {meta.stageCardSponsor && (
                <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-sm text-white/85" data-testid="stage-presented-by">
                  <span className="text-xs uppercase tracking-[0.2em] text-[#F0A71F]">Presented by</span>
                  {meta.stageCardSponsorLogo ? <img src={meta.stageCardSponsorLogo} alt={meta.stageCardSponsor} className="h-6 max-w-[8rem] object-contain" /> : <span className="font-semibold">{meta.stageCardSponsor}</span>}
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            {/* Sized off the frame, up to its usual size, so it's whole on a phone's small stage (PM, 23 Dec: cut top and bottom at 390). */}
            <img src="/logo-wave.png?v=2" alt="" className="relative w-auto opacity-90" style={{ height: "min(5rem, 14cqw)" }} />
            <p className="relative font-semibold leading-tight text-white/85" style={{ ...HEADLINE_FONT, fontSize: "min(1.875rem, 6cqw)" }}>
              {idleTitle ?? meta.eventName ?? "Back shortly"}
            </p>
            <p className="relative text-white/50" style={{ fontSize: "min(1rem, 4.3cqw)" }}>{idleLine}</p>
          </>
        )}
      </div>
    ) : (
      <>
        {/* The background shows only between and behind the tiles, which is
            exactly where a set would be. Media and the break clock cover the
            frame, so they hide it without needing to be told to. */}
        <BackgroundLayer url={meta.backgroundUrl ?? ""} />
        <StageLayout tiles={tiles} layout={meta.stageLayout} fit={meta.tileFit} muted={muted} order={meta.stageOrder} onReorder={onReorder} />
        {/* Burnt in only when the host ticks "Put captions in the stream" (off by default); otherwise the watch page draws its own. */}
        {meta.captionsBurn === true && <Captions caption={caption} lifted={Boolean(ticker)} />}
      </>
    );

  // Graphics sit above whatever the stage is doing — that is the point of
  // them. The server only sends a value when the graphic is switched on, so
  // nothing here has to decide whether it should be drawn.
  //
  // The wrapper does two jobs: it is the positioning context for every overlay
  // below, and it is the container the overlays size their type against, so a
  // banner reads the same on a 1080p broadcast as in a 400px console panel.
  return (
    <div className="relative h-full w-full" style={{ containerType: "inline-size" }} data-stage-root>
      {body}
      <BannerOverlay
        title={banner}
        subtitle={meta.bannerSubtitle ?? ""}
        lifted={Boolean(ticker)}
      />
      <TickerOverlay text={ticker} />
      <LogoOverlay url={meta.logoUrl ?? ""} corner={meta.logoCorner} size={meta.logoSize} plate={meta.logoPlate} />
    </div>
  );
}

/** Burned into the frame, so they reach the recording and every destination. */
export function Captions({ caption, lifted }: { caption?: CaptionLine | null; lifted?: boolean }) {
  if (!caption?.text) return null;
  const who = speakerLabel(caption);
  return (
    <div className={`pointer-events-none absolute inset-x-0 bottom-0 flex justify-center px-6 ${lifted ? "pb-[7%]" : "pb-6"}`}>
      <p data-testid="stage-captions" className="max-w-4xl rounded-xl bg-black/75 px-5 py-2.5 text-center text-lg leading-snug text-white backdrop-blur-sm sm:text-xl">
        {who && <span className="mr-2 font-semibold text-[#F0A71F]">{who}:</span>}
        {caption.text}
      </p>
    </div>
  );
}
