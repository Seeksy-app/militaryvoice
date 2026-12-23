import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Captions, HiddenVoices, LogoOverlay, NameTagContext, StageGrid, Tile, TickerOverlay, useStageRoom, type NameTagStyle, type RoomMeta, type StageTile } from "@/components/StageView";
import { apiRequest } from "@/lib/queryClient";
import type { CaptionLine } from "@/components/captions/LiveCaptions";
import type { Track } from "livekit-client";
import { newestOfPair, makeRoom, shareInScene, shareLayout, sharePlan, sharedScreen } from "@/components/room/shareStage";
import { useClipSync } from "@/components/room/clipSound";
import { useReadyScene } from "@/components/room/mediaReady";
import { practiceTile, usePractice } from "@/components/room/practiceGuest";
import { useTalkingGuest } from "@/components/room/PracticeTalk";
import { AwayScreen } from "@/components/room/AwayScreen";
import { setStageAway } from "@/components/room/stageAway";
import {
  CARD_TITLE, awayNow, boxCast, castOf, countdownText, gridColumns, isClipSound, isKeptShare, isPlayer, musicCreditOf, roomStageMeta, sceneOf, shownOnStage, studioIdFromRoom,
  type RoomAway, type RoomBox, type RoomBoxShape, type RoomCardSlot, type RoomCorner, type RoomLive, type RoomLook, type RoomProfile,
} from "@shared/roomLook";

/** The room name inside a LiveKit token ("my-12"), without verifying anything: the page only needs to know which look to read. */
function roomOfToken(token: string | null): string {
  try {
    const part = (token ?? "").split(".")[1] ?? "";
    const json = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/"))) as { video?: { room?: string } };
    return json.video?.room ?? "";
  } catch {
    return "";
  }
}

/**
 * The Room's picture: the same thing the recorder films, drawn from the same two sources.
 * People come from the LiveKit room (only those not sent backstage (stage = "off") are shown or heard);
 * the look (scenes, background, logo, banners, intro, outro) comes from Podcasting's look
 * endpoint; which scene is on, which banner is showing and which clip is playing come from the
 * room's metadata, which is ours. Nothing here decides any of it.
 */
export function RoomPicture({
  url,
  token,
  studioId,
  lookKey,
  name,
  muted = false,
  forRecording = false,
  onMediaEnded,
  onState,
  extra,
  extraCounts = false,
  onCaptions,
  clean = false,
  hostView = false,
  beforeShow = false,
}: {
  url: string | null;
  token: string | null;
  /** From the token when not given (the recorder's page has only the token). */
  studioId?: number | null;
  lookKey: string | null;
  name?: string;
  muted?: boolean;
  forRecording?: boolean;
  onMediaEnded?: () => void;
  onState?: (s: { connected: boolean; failed: boolean }) => void;
  /** People drawn on this page only, never in the room (the host's practice guest). The recorder's and viewers' pages never pass any. */
  extra?: StageTile[];
  /** They count as someone on stage, so stepping off leaves them in the picture. Not while recording or live: viewers can't see them. */
  extraCounts?: boolean;
  /** A watch page draws its own captions band and CC button: the latest line, and whether the host left captions for viewers on (watch on, not burnt in). */
  onCaptions?: (c: { line: CaptionLine | null; own: boolean }) => void;
  /** The recording's copy (record clean): never burn captions in, whatever the room says. */
  clean?: boolean;
  /** The host's own stage: it tells the room which scene a share started on, and says when a share isn't in this scene. */
  hostView?: boolean;
  /** The host's stage, not recording and not live: the holding card says the show is about to begin, not "We'll be right back" (PM, 23 Dec). */
  beforeShow?: boolean;
}) {
  const id = studioId ?? studioIdFromRoom(roomOfToken(token));
  const [look, setLook] = useState<RoomLook | null>(null);
  const [corner, setCorner] = useState<RoomCorner | null>(null);
  // "We'll be right back": the show's art, name and line, for whenever nobody is on stage.
  const [away, setAway] = useState<RoomAway | null>(null);
  const lookRef = useRef<RoomLook | null>(null);
  const liveRef = useRef<RoomLive>({});
  // Who is shown depends on the scene on air, so the stage is read again when that changes.
  const [pickKey, setPickKey] = useState("");
  const { tiles, meta: raw, connected, failed, caption } = useStageRoom(
    url, token, muted, undefined, forRecording,
    (a) => shownOnStage(a, lookRef.current, liveRef.current),
    pickKey,
    true,
  );
  const onAir = raw as unknown as RoomLive;
  // Captions in the frame only when the host ticks "Put captions in the stream" (off by default; Engineering sets it in the room).
  // The recorder's clean copy never burns them (Andrew, 30 Nov: record clean), so clips don't get captions twice.
  const burnt = !clean && (raw as RoomMeta).captionsBurn === true ? caption : null;
  // The watch page's own band: only when "Show captions on the watch page" is on and they aren't burnt in already.
  const ownCaptions = (raw as RoomMeta).captionsWatch !== false && (raw as RoomMeta).captionsBurn !== true;
  useEffect(() => { onCaptions?.({ line: ownCaptions ? caption : null, own: ownCaptions }); }, [caption, ownCaptions, onCaptions]);
  // What's drawn: the scene on air, held on the one before while a clip's first frame loads (no black between).
  const held = useReadyScene(look, onAir);
  const live: RoomLive = held === onAir.activeScene ? onAir : { ...onAir, activeScene: held ?? undefined };
  liveRef.current = live;
  lookRef.current = look;
  const sceneKey = `${live.activeScene ?? ""}:${look?.rev ?? 0}`;
  useEffect(() => { setPickKey(sceneKey); }, [sceneKey]);

  useEffect(() => { onState?.({ connected, failed }); }, [connected, failed, onState]);
  // The host's Pause / Play / From the start: this page's copy of the clip follows (the recording and the stream).
  const root = useRef<HTMLDivElement>(null);
  useClipSync(root, onAir.clip, onAir.activeScene, !!onAir.playing);

  // The look, again whenever Podcasting saves (lookRev changes on the room).
  useEffect(() => {
    if (!id || !lookKey) return;
    let alive = true;
    let again: number | undefined;
    // Tried a few times: a recording that missed it once would film the whole show without the look.
    const load = (tries: number) => {
      void fetch(`/api/room/${id}/look?k=${encodeURIComponent(lookKey)}`)
        .then((r) => { if (r.ok) return r.json(); if (r.status === 404) return null; throw new Error(String(r.status)); })
        .then((j: { look?: RoomLook; corner?: RoomCorner | null; away?: RoomAway | null } | null) => { if (alive && j?.look) { setLook(j.look); setCorner(j.corner ?? null); setAway(j.away ?? null); } })
        .catch(() => { if (alive && tries < 5) again = window.setTimeout(() => load(tries + 1), 1000 * 2 ** tries); });
    };
    load(0);
    return () => { alive = false; window.clearTimeout(again); };
  }, [id, lookKey, onAir.lookRev, onAir.showRev]);

  // A banner shows for its own seconds, so re-read the clock when it is due to go.
  const [now, setNow] = useState(() => Date.now());
  const until = live.showing?.until ?? 0;
  useEffect(() => {
    setNow(Date.now());
    if (until <= Date.now()) return;
    const t = window.setTimeout(() => setNow(Date.now()), until - Date.now() + 50);
    return () => window.clearTimeout(t);
  }, [until]);

  const { meta, banner } = useMemo(
    () => roomStageMeta(look, live, name || (raw as RoomMeta).studioName || "", window.location.origin, now, corner),
    [look, corner, live.activeScene, live.showing, live.playing, live.ticker?.on, live.ticker?.text, name, now], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // v3: the player bot is heard, never drawn; the scene type decides who is drawn and how.
  // The host page's clip sound is for the people in the studio; this page plays its own copy of the clip.
  const players = tiles.filter((t) => isPlayer(t.identity) && !isClipSound(t.identity) && !isKeptShare(t.identity));
  // The practice guest (extra) is only here when the host put it on stage, so it's always drawn (pinned).
  const people = [...tiles.filter((t) => !isPlayer(t.identity)), ...(extra ?? []).map((t) => ({ ...t, pinned: true }))];
  const castPeople = people.map((t) => ({ identity: t.identity, host: /^owner-/.test(t.identity) && !/-cam-/.test(t.identity), who: t.identity, pinned: !!t.pinned, since: t.since }));
  // Studio v3 drawing only when the server says it's on; otherwise the v2 stage, exactly as before.
  const v3 = live.v3 === true;
  const scene = v3 ? sceneOf(look, live) : undefined;
  const cast = castOf(castPeople, scene);
  const drawn = scene?.type ? cast.drawn.map((id) => people.find((t) => t.identity === id)!).filter(Boolean) : people;
  const heard = scene?.type ? people.filter((t) => !cast.drawn.includes(t.identity)) : [];
  const media = !live.playing && scene?.type === "media" && scene.media?.url ? scene.media : null;
  // A media scene's video repeats unless it's a play-once clip (Present's Video file, Media's Play).
  const loop = scene?.loop === true;
  const stageMeta = media && drawn.length
    // Media with people: the clip or picture big, the people stacked beside it (looping).
    ? { ...meta, stageMediaPlaying: true, stageMediaUrl: media.url, stageMediaKind: (media.mime ?? "").startsWith("image") ? "image" : "video", stageMediaPeople: true, stageMediaLabel: loop ? "Scene (loop)" : "Scene", stageOrder: cast.drawn.join(",") }
    : scene?.type && cast.layout ? { ...meta, stageLayout: cast.layout, stageOrder: cast.drawn.join(",") } : meta;
  const card = v3 && live.playing && live.playing.slot !== "intro" && live.playing.slot !== "outro" ? live.playing : null;
  const style = v3 && look?.style ? { ...look.style, font: roomFontName(look.style.font) } : undefined;
  const credit = v3 ? musicCreditOf(look, live) : "";
  useRoomFont(style?.font);
  const tag: NameTagStyle | null = style ? { style: style.nameTag, show: style.showNames, size: style.textSize, font: style.font, color: style.brandColor } : null;
  const ticker = String((meta as { tickerText?: string }).tickerText ?? "");
  const bg = String((meta as { backgroundUrl?: string }).backgroundUrl ?? "");
  const logo = String((meta as { logoUrl?: string }).logoUrl ?? "");

  // Countdown: re-read the clock every second while it runs.
  useEffect(() => {
    if (card?.slot !== "countdown") return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [card?.slot, card?.at]);

  // The scene's own layout (the layout editor): its boxes replace the type's layout. Cards, the
  // intro and the outro still take the whole frame while they play.
  const boxed = v3 && !live.playing && !!scene?.boxes?.length;
  const bc = boxed ? boxCast(castPeople, scene) : null;
  // Someone put On stage with no box for them: make room (the media big with everyone beside it, or everyone in a grid).
  const sceneMedia = boxed && scene?.media?.url ? scene.media : null;
  const room = bc ? makeRoom({ boxes: scene!.boxes!, boxDrawn: bc.drawn, extra: bc.extra, hasMedia: !!sceneMedia }) : null;
  const tilesOf = (ids: string[]) => ids.map((id) => people.find((t) => t.identity === id)).filter((t): t is StageTile => !!t);

  // A shared screen goes on stage as its own picture (Andrew, 20 Dec: it had replaced his camera, and his Media box
  // stayed empty). Anyone shown who shares, the host first. A scene with a Media box puts it there and the cameras
  // stay put; any other scene, a clip or picture scene included, shows it big with the people stacked beside it.
  // Cards, the intro and the outro still take the whole frame. Stop sharing and the scene is exactly as it was: none
  // of this is saved, and the scene on air never changes.
  // A share stays on through scene changes; each scene shows it only where it's designed to (shareInScene).
  // Someone who stepped off while sharing leaves their screen up (keepShare.ts).
  const shareOrder = useRef(new Map<string, number>());
  const sharers = newestOfPair<Track, StageTile & { pinned?: boolean }>(people, tiles.filter((t) => isKeptShare(t.identity)), shareOrder.current);
  const anyShare = sharedScreen<Track>(sharers);
  const shareKey = sharers.find((t) => anyShare && t.screen === anyShare)?.shareKey ?? anyShare?.sid ?? "";
  const inScene = shareInScene(v3 ? scene : undefined, live.share, shareKey);
  useShareStart(hostView, shareKey, onAir);
  const plan = sharePlan<Track, StageTile>({ people: sharers, playing: !!live.playing || !inScene, boxes: boxed ? scene?.boxes : null, boxDrawn: bc?.drawn ?? null, drawn, extra: bc?.extra });
  const share = plan.screen, mediaBox = plan.mediaBox, beside = plan.beside;
  const logoCorner = String((meta as { logoCorner?: string }).logoCorner ?? "");
  const logoPlate = (meta as { logoPlate?: string }).logoPlate;

  const full = share && !mediaBox ? (
    <NameTagContext.Provider value={tag}>
      <ShareStage main={<ScreenPicture track={share} />} people={beside} bg={bg} logo={logo} logoCorner={logoCorner} logoPlate={logoPlate} muted={muted} caption={burnt} />
    </NameTagContext.Provider>
  ) : room?.mode === "beside" && sceneMedia ? (
    <NameTagContext.Provider value={tag}>
      <ShareStage main={<MediaPicture media={sceneMedia} loop={loop} muted={muted} />} people={tilesOf(room.ids)} bg={bg} logo={logo} logoCorner={logoCorner} logoPlate={logoPlate} muted={muted} caption={burnt} />
    </NameTagContext.Provider>
  ) : room?.mode === "grid" ? (
    <NameTagContext.Provider value={tag}>
      <BoxStage boxes={[AUTO_GRID]} byBox={{ [AUTO_GRID.id]: room.ids }} people={people} media={null} bg={bg} logo={logo} logoCorner={logoCorner} logoPlate={logoPlate} muted={muted} caption={burnt} />
    </NameTagContext.Provider>
  ) : boxed && bc ? (
    <NameTagContext.Provider value={tag}>
      <BoxStage boxes={scene!.boxes!} byBox={bc.byBox} people={people} media={scene!.media?.url ? scene!.media : null} screen={share} loop={loop} bg={bg} logo={logo} logoCorner={logoCorner} logoPlate={logoPlate} muted={muted} caption={burnt} />
    </NameTagContext.Provider>
  ) : card ? (
    <RoomCard slot={card.slot as RoomCardSlot} text={card.slot === "countdown" ? countdownText(card, now) : ""} name={name || (raw as RoomMeta).studioName || ""} bg={bg} logo={logo} color={style?.brandColor} font={style?.font} />
  ) : media && !drawn.length ? (
    <SceneMedia url={media.url} image={(media.mime ?? "").startsWith("image")} muted={muted} loop={loop} />
  ) : !live.playing && scene?.type === "profile" ? (
    <ProfileCard p={scene.profile ?? {}} people={people} bg={bg} logo={logo} color={style?.brandColor} font={style?.font} />
  ) : null;

  // Nobody and no shared screen on stage: "We'll be right back" until there is. From the moment this page has first connected, so it also
  // covers this page's own connection dropping.
  const [joined, setJoined] = useState(false);
  // The host's own preview can connect just before the host does: a moment's wait there, so it doesn't flash as they walk
  // in. Never on the recording, the stream or the watch page.
  useEffect(() => {
    if (!connected || joined) return;
    const t = window.setTimeout(() => setJoined(true), hostView ? 2000 : 0);
    return () => window.clearTimeout(t);
  }, [connected, joined, hostView]);
  // The practice guest counts while rehearsing, so it stays when the host steps off (Andrew, 23 Dec). While recording or
  // live it doesn't: it's on the host's page only, and the host sees what viewers do.
  const isAway = joined && awayNow(tiles.filter((t) => !isPlayer(t.identity) && !t.lost).length + (extraCounts ? extra?.length ?? 0 : 0) + (share ? 1 : 0), live, sceneOf(look, live));
  // The host's people row and scene cards say what the stage shows (stageAway.ts).
  useEffect(() => {
    if (!hostView) return;
    setStageAway(isAway);
    return () => setStageAway(false);
  }, [hostView, isAway]);

  const besideCorner = useBesideCorner(root, !!banner);
  // Who a full-frame picture draws (everyone else is still heard).
  const fullDrawn = share && !mediaBox ? plan.drawn : room && room.mode !== "none" ? room.ids : bc ? bc.drawn : [];

  return (
    <div ref={root} className="relative h-full w-full" style={{ containerType: "inline-size" }} data-stage-root>
      {players.map((t) => <PlayerAudio key={t.identity} tile={t} muted={muted} />)}
      {/* A shared browser tab's own sound (Share tab audio), beside the sharer's voice, for whoever is shown. */}
      {inScene && sharers.filter((t) => t.shareAudio).map((t) => <PlayerAudio key={`${t.identity}-share`} tile={{ ...t, audio: t.shareAudio ?? null }} muted={muted} />)}
      {isAway ? (
        <>
          <AwayScreen away={away} bg={bg} color={style?.brandColor} font={style?.font} />
          <TickerOverlay text={ticker} />
          {/* Anyone still here lost their connection: heard again the moment it's back. */}
          <HiddenVoices tiles={people} muted={muted} />
        </>
      ) : full ? (
        <>
          {full}
          {/* The scrolling banner over boxed scenes, cards and profiles too (StageGrid draws its own). */}
          <TickerOverlay text={ticker} />
          <HiddenVoices tiles={people.filter((t) => !fullDrawn.includes(t.identity))} muted={muted} />
        </>
      ) : (
        <NameTagContext.Provider value={tag}>
          <StageGrid tiles={drawn} meta={{ ...(stageMeta as unknown as RoomMeta), captionsBurn: burnt != null }} muted={muted} caption={burnt} idleTitle={name || "Starting soon"} idleLine={beforeShow ? "The show begins in a moment." : undefined} onMediaEnded={onMediaEnded} />
          <HiddenVoices tiles={heard} muted={muted} />
        </NameTagContext.Provider>
      )}
      {credit && (
        // CC BY music: the credit is on the picture while the track plays, opposite the logo's corner.
        <div className="pointer-events-none absolute z-40" style={{ bottom: ticker ? "7.5%" : "2.2%", ...(String((stageMeta as { logoCorner?: string }).logoCorner ?? "").endsWith("right") && String((stageMeta as { logoCorner?: string }).logoCorner).startsWith("bottom") ? { left: "2.2%" } : { right: "2.2%" }) }} data-testid="room-music-credit">
          <p className="rounded-[0.6cqw] text-white/90" style={{ ...fontOf(style?.font), background: "rgba(4,16,43,0.55)", padding: "0.35cqw 0.9cqw", fontSize: "1.25cqw", fontWeight: 500, lineHeight: 1.2, borderLeft: `0.3cqw solid ${style?.brandColor || "#F0A71F"}` }}>{credit}</p>
        </div>
      )}
      {hostView && anyShare && !inScene && !live.playing && (
        // The host's own stage only (never the recording or viewers): the share is still on, just not in this scene.
        <div className="pointer-events-none absolute left-3 top-3 z-50 rounded-md bg-black/70 px-2.5 py-1 text-xs font-medium text-white" data-testid="room-share-hidden">
          Sharing your screen · not in this scene
        </div>
      )}
      {banner && (
        <div className="pointer-events-none absolute z-30" style={{ left: besideCorner.left ? `max(4%, ${besideCorner.left}px)` : "4%", right: besideCorner.right ? `max(4%, ${besideCorner.right}px)` : "4%", bottom: "9%" }} data-testid="room-banner">
          <div className="text-white shadow-lg" style={{ background: "rgba(5,56,119,0.96)", borderLeft: "0.7cqw solid #F0A71F", borderRadius: "1cqw", padding: "1.1cqw 2cqw", fontSize: "2.6cqw", fontWeight: 600, lineHeight: 1.25 }}>
            {banner}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The host's stage tells the room which scene a share started on (shareInScene), once per share, and clears it when the
 * share stops. It waits a moment so the room's own state has arrived (a stage opened mid-share sees the share already
 * recorded and leaves it), and it never writes for a share the room already has.
 */
function useShareStart(on: boolean, key: string, live: RoomLive) {
  const seen = useRef("");
  const recorded = live.share?.key ?? "";
  const scene = live.activeScene ?? "";
  useEffect(() => {
    if (!on || !scene) return;
    const had = seen.current;
    if (key) seen.current = key;
    const want = key && recorded !== key ? { scene, key } : !key && had && recorded === had ? { scene: null, key: had } : null;
    if (!want) return;
    const t = window.setTimeout(() => {
      void apiRequest("POST", "/api/host/my-studio/share", want).catch(() => {});
      if (!key) seen.current = "";
    }, 1500);
    return () => window.clearTimeout(t);
  }, [on, key, recorded, scene]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * Studio v2 (UI/UX, 26 Nov: the lower third sat on the logo tile): with the show's icon in a bottom corner, the banner
 * starts 12px past it (bottom left) or stops 12px short of it (bottom right). The icon already rises over the ticker
 * (ShowCorner), so the three never overlap. Top corners and no icon leave the banner at its usual 4% margins.
 */
export function useBesideCorner(root: React.RefObject<HTMLDivElement>, on: boolean) {
  const [beside, setBeside] = useState<{ left?: number; right?: number }>({});
  useEffect(() => {
    const r = root.current;
    if (!on || !r) { setBeside({}); return; }
    const measure = () => {
      const fr = r.getBoundingClientRect();
      const el = r.querySelector<HTMLElement>('[data-testid="show-corner"]');
      const me = el?.getBoundingClientRect();
      let next: { left?: number; right?: number } = {};
      if (el && me && me.width && fr.width && el.style.visibility !== "hidden" && me.top > fr.top + fr.height / 2) {
        next = me.left - fr.left < fr.width / 2 ? { left: Math.round(me.right - fr.left + 12) } : { right: Math.round(fr.right - me.left + 12) };
      }
      setBeside((cur) => (cur.left === next.left && cur.right === next.right ? cur : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(r);
    const t = window.setInterval(measure, 1000);
    return () => { ro.disconnect(); window.clearInterval(t); };
  }, [root, on]);
  return beside;
}

/** The player bot's sounds and music, straight to the speakers (not through the voice leveler, so its own volume holds). */
function PlayerAudio({ tile, muted }: { tile: StageTile; muted: boolean }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    // Muted (the host's preview): not attached, since attach() unmutes the element. The host
    // already hears the player bot through the studio's own room.
    if (!el || !tile.audio || muted) return;
    tile.audio.attach(el);
    return () => { tile.audio?.detach(el); };
  }, [tile.audio, muted]);
  return <audio ref={ref} autoPlay muted={muted} data-testid="room-player-audio" />;
}

/**
 * The Style fonts, self-hosted from client/public/fonts (OFL only, licences in its README; no font
 * CDN on the filmed page). Loaded from /fonts/<slug>.woff2 when the look names one, and Inter, the
 * fallback, always. Anything else is Inter. Zilla Slab replaced Roboto Slab (Apache 2.0) on 21 Nov;
 * an old look that still names Roboto Slab gets Zilla Slab.
 */
const ROOM_FONTS = ["Inter", "Montserrat", "Oswald", "Bebas Neue", "Source Sans 3", "Merriweather", "Playfair Display", "Zilla Slab"];
/** Fonts that come in fixed weights, one file each; the rest are variable (100-900) in one file. */
const FIXED_WEIGHTS: Record<string, string[]> = { "Bebas Neue": ["400"], "Zilla Slab": ["400", "600", "700"] };
export const roomFontName = (font?: string) => (font === "Roboto Slab" ? "Zilla Slab" : font);
function loadRoomFont(font: string) {
  if (typeof FontFace === "undefined" || !ROOM_FONTS.includes(font)) return;
  if (Array.from(document.fonts as unknown as Iterable<FontFace>).some((f) => f.family.replace(/["']/g, "") === font)) return;
  const slug = font.toLowerCase().replace(/\s+/g, "-");
  const weights = FIXED_WEIGHTS[font];
  const files = !weights ? [{ url: `/fonts/${slug}.woff2`, weight: "100 900" }] : weights.length === 1 ? [{ url: `/fonts/${slug}.woff2`, weight: weights[0] }] : weights.map((w) => ({ url: `/fonts/${slug}-${w}.woff2`, weight: w }));
  for (const f of files) {
    const face = new FontFace(font, `url(${f.url}) format("woff2")`, { weight: f.weight, display: "swap" });
    document.fonts.add(face);
    void face.load().catch(() => { document.fonts.delete(face); });
  }
}
function useRoomFont(font?: string) {
  useEffect(() => {
    loadRoomFont("Inter");
    if (font) loadRoomFont(font);
  }, [font]);
}

const fontOf = (font?: string) => ({ fontFamily: font ? `'${font}', 'Inter', sans-serif` : "'General Sans', 'Inter', sans-serif" });
const colorOf = (c?: string) => (/^#[0-9a-f]{6}$/i.test(c ?? "") ? (c as string) : "#F0A71F");

function Backdrop({ bg }: { bg: string }) {
  if (/^#[0-9a-f]{6}$/i.test(bg)) return <div className="absolute inset-0" style={{ background: bg }} aria-hidden="true" />;
  if (bg) return <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${JSON.stringify(bg).slice(1, -1)})` }} aria-hidden="true" />;
  return <div className="absolute inset-0 bg-gradient-to-br from-[#0a3a8f] to-[#04102b]" aria-hidden="true" />;
}

/** Be right back, Starting soon, Thank you and the Countdown: drawn live in the owner's look, no video file. */
function RoomCard({ slot, text, name, bg, logo, color, font }: { slot: RoomCardSlot; text: string; name: string; bg: string; logo: string; color?: string; font?: string }) {
  const accent = colorOf(color);
  const done = slot === "countdown" && text === "We're starting";
  return (
    <div className="absolute inset-0 overflow-hidden text-white" data-testid={`room-card-${slot}`}>
      <Backdrop bg={bg} />
      <div className="absolute inset-0 bg-[#04102b]/45" aria-hidden="true" />
      <div className="relative flex h-full w-full flex-col items-center justify-center gap-[2.4cqw] px-[6cqw] text-center" style={fontOf(font)}>
        {logo && <img src={logo} alt="" className="h-[9cqw] w-auto max-w-[40cqw] object-contain" />}
        <p className="font-bold uppercase tracking-[0.3em]" style={{ color: accent, fontSize: "1.7cqw" }}>{name}</p>
        <p className="font-semibold leading-tight [text-wrap:balance]" style={{ fontSize: slot === "countdown" && !done ? "3.2cqw" : "6cqw" }}>{done ? text : CARD_TITLE[slot]}</p>
        {slot === "countdown" && !done && <p className="font-bold tabular-nums leading-none" style={{ fontSize: "13cqw" }} data-testid="room-countdown">{text}</p>}
        <div className="h-[0.5cqw] w-[12cqw] rounded-full" style={{ background: accent }} aria-hidden="true" />
      </div>
    </div>
  );
}

/**
 * A scene's own layout: each box where the editor put it, as fractions of the frame, later boxes on
 * top. A box with nobody (or no media) for it isn't drawn. Same tiles, name tags and talking ring
 * as every other layout, so the recording and the stream look like the rest of the show.
 */
function BoxStage({ boxes, byBox, people, media, screen = null, loop = true, bg, logo, logoCorner, logoPlate, muted, caption }: {
  boxes: RoomBox[]; byBox: Record<string, string[]>; people: StageTile[]; media: { url: string; mime?: string } | null;
  /** A shared screen: it fills the Media box in place of the scene's clip or picture while it's shared. */
  screen?: Track | null; loop?: boolean;
  bg: string; logo: string; logoCorner: string; logoPlate?: string; muted: boolean; caption?: CaptionLine | null;
}) {
  const tileOf = (id: string) => people.find((t) => t.identity === id);
  return (
    <div className="absolute inset-0 overflow-hidden" data-testid="room-box-stage">
      <Backdrop bg={bg} />
      {boxes.map((b, i) => {
        const ids = byBox[b.id] ?? [];
        if (b.kind === "media" ? !media && !screen : !ids.length) return null;
        const style = { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, zIndex: i + 1 };
        return (
          <div key={b.id} className="absolute [container-type:size]" style={style} data-testid={`room-box-${b.kind}`}>
            {b.kind === "media" && screen ? (
              <Shaped shape={b.shape}><ScreenPicture track={screen} cover={b.fit === "cover"} /></Shaped>
            ) : b.kind === "media" && media ? (
              <Shaped shape={b.shape}>
                {(media.mime ?? "").startsWith("image")
                  ? <img src={media.url} alt="" className={`h-full w-full ${b.fit === "cover" ? "object-cover" : "object-contain"}`} />
                  : <video key={media.url} src={media.url} autoPlay playsInline loop={loop} muted={muted} className={`h-full w-full ${b.fit === "cover" ? "object-cover" : "object-contain"}`} />}
              </Shaped>
            ) : b.kind === "camera" ? (
              <Shaped shape={b.shape}>{tileOf(ids[0]) && <Tile tile={tileOf(ids[0])!} muted={muted} fit="full" flat contain={b.fit === "contain"} />}</Shaped>
            ) : (
              <BoxGrid ids={ids} box={b} tileOf={tileOf} muted={muted} />
            )}
          </div>
        );
      })}
      {logo && <div className="absolute inset-0 z-[60]"><LogoOverlay url={logo} corner={logoCorner} size={150} plate={logoPlate} /></div>}
      <div className="absolute inset-0 z-[61]"><Captions caption={caption} /></div>
    </div>
  );
}

/** A shared screen: all of it, never cropped unless its box says cover. Picture only (its sound is the sharer's shareAudio). */
function ScreenPicture({ track, cover = false }: { track: Track; cover?: boolean }) {
  // When the share changes hands (its sharer steps off or comes back: keepShare.ts), the old picture stays until the new
  // one has arrived, so the screen never blinks.
  const [shown, setShown] = useState(track);
  const both = shown === track ? [track] : [shown, track];
  useEffect(() => {
    if (shown === track) return;
    const t = window.setTimeout(() => setShown(track), 3000); // never stuck on an old picture
    return () => window.clearTimeout(t);
  }, [shown, track]);
  return (
    <div className="relative h-full w-full">
      {both.map((t) => <ScreenVideo key={t.sid ?? "local"} track={t} cover={cover} onPicture={t === track ? () => setShown(track) : undefined} />)}
    </div>
  );
}
function ScreenVideo({ track, cover, onPicture }: { track: Track; cover: boolean; onPicture?: () => void }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => { track.detach(el); };
  }, [track]);
  return <video ref={ref} autoPlay playsInline muted onLoadedData={onPicture} className={`absolute inset-0 h-full w-full ${cover ? "object-cover" : "object-contain"}`} data-testid="room-screen" />;
}

/** Everyone on stage in one grid: a scene's own layout with no box for someone put On stage. */
const AUTO_GRID: RoomBox = { id: "auto-grid", kind: "grid", x: 0.03, y: 0.05, w: 0.94, h: 0.9, shape: "rounded" };

/** A scene's clip or picture, all of it. */
function MediaPicture({ media, loop, muted }: { media: { url: string; mime?: string }; loop: boolean; muted: boolean }) {
  return (media.mime ?? "").startsWith("image")
    ? <img src={media.url} alt="" className="h-full w-full object-contain" />
    : <video key={media.url} src={media.url} autoPlay playsInline loop={loop} muted={muted} className="h-full w-full object-contain" />;
}

/**
 * Something big on the left (a shared screen, or a Media box's clip or picture when the scene's boxes can't hold
 * everyone on stage) and the people stacked on the right.
 */
function ShareStage({ main, people, bg, logo, logoCorner, logoPlate, muted, caption }: {
  main: ReactNode; people: StageTile[]; bg: string; logo: string; logoCorner: string; logoPlate?: string; muted: boolean; caption?: CaptionLine | null;
}) {
  const lay = shareLayout(people.length, !!logo && (!logoCorner || logoCorner === "top-right"));
  const at = (r: { x: number; y: number; w: number; h: number }) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
  return (
    <div className="absolute inset-0 overflow-hidden" data-testid="room-share-stage">
      <Backdrop bg={bg} />
      <div className="absolute z-[1] [container-type:size]" style={at(lay.screen)}>
        <Shaped shape="rounded">{main}</Shaped>
      </div>
      {lay.people.map((r, i) => (
        <div key={people[i].identity} className="absolute z-[2] [container-type:size]" style={at(r)} data-testid="room-share-person">
          <Shaped shape="rounded"><Tile tile={people[i]} muted={muted} fit="full" flat /></Shaped>
        </div>
      ))}
      {logo && <div className="absolute inset-0 z-[60]"><LogoOverlay url={logo} corner={logoCorner} size={150} plate={logoPlate} /></div>}
      <div className="absolute inset-0 z-[61]"><Captions caption={caption} /></div>
    </div>
  );
}

/** A box's shape. A circle is the biggest one that fits, centred. */
function Shaped({ shape, children }: { shape?: RoomBoxShape; children: ReactNode }) {
  if (shape === "circle") {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <div className="grid grid-cols-1 grid-rows-1 overflow-hidden rounded-full" style={{ width: "min(100cqw, 100cqh)", height: "min(100cqw, 100cqh)" }}>{children}</div>
      </div>
    );
  }
  // One track the box's own size (minmax(0, 1fr)): an auto row grew to a tall clip's height, so a vertical video
  // filled the width and lost its bottom, unlike the editor (Andrew, 1 Dec: "when plays is cut off at the bottom").
  return <div className={`grid h-full w-full grid-cols-1 grid-rows-1 overflow-hidden ${shape === "square" ? "" : "rounded-[1.4cqmin]"}`}>{children}</div>;
}

/** A camera grid: everyone it holds, each as big as the box allows. */
function BoxGrid({ ids, box, tileOf, muted }: { ids: string[]; box: RoomBox; tileOf: (id: string) => StageTile | undefined; muted: boolean }) {
  // The box's own shape in pixels: the frame is 16:9, so w/h × 16/9.
  const cols = gridColumns(ids.length, (box.w / box.h) * (16 / 9));
  const rows = Math.ceil(ids.length / cols);
  return (
    <div className="grid h-full w-full gap-[1.5cqmin]" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
      {ids.map((id) => {
        const t = tileOf(id);
        return t ? (
          <div key={id} className="relative min-h-0 min-w-0 [container-type:size]">
            <Shaped shape={box.shape}><Tile tile={t} muted={muted} fit="full" flat contain={box.fit === "contain"} /></Shaped>
          </div>
        ) : null;
      })}
    </div>
  );
}

/** A Video or picture scene: the clip (with its sound; looping unless it plays once) or the picture fills the frame. */
function SceneMedia({ url, image, muted, loop }: { url: string; image: boolean; muted: boolean; loop: boolean }) {
  return (
    <div className="absolute inset-0 bg-black" data-testid="room-scene-media">
      {image ? <img src={url} alt="" className="h-full w-full object-contain" /> : <video key={url} src={url} autoPlay playsInline loop={loop} muted={muted} className="h-full w-full object-contain" />}
    </div>
  );
}

/** A Profile scene: the guest's card, full frame. The photo is theirs, or their camera picture when they joined with one. */
function ProfileCard({ p, people, bg, logo, color, font }: { p: RoomProfile; people: StageTile[]; bg: string; logo: string; color?: string; font?: string }) {
  const accent = colorOf(color);
  const person = p.who ? people.find((t) => t.identity === p.who) : undefined;
  const name = p.name || person?.name || "";
  const title = p.title || person?.displayTitle || "";
  const photo = p.photo?.url || person?.photoUrl || "";
  return (
    <div className="absolute inset-0 overflow-hidden text-white" data-testid="room-profile">
      <Backdrop bg={bg} />
      <div className="absolute inset-0 bg-[#04102b]/35" aria-hidden="true" />
      {logo && <img src={logo} alt="" className="absolute right-[3cqw] top-[3cqw] h-[6cqw] w-auto object-contain" />}
      <div className="relative flex h-full w-full items-center gap-[5cqw] px-[8cqw]" style={fontOf(font)}>
        <div className="aspect-square w-[30cqw] shrink-0 overflow-hidden rounded-full ring-[0.6cqw]" style={{ ["--tw-ring-color" as string]: accent }}>
          {photo ? <img src={photo} alt="" className="h-full w-full object-cover object-[50%_28%]" /> : <div className="flex h-full w-full items-center justify-center bg-[#053877] font-bold" style={{ fontSize: "9cqw" }}>{name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</div>}
        </div>
        <div className="min-w-0 space-y-[1.2cqw]">
          <p className="font-bold leading-tight [text-wrap:balance]" style={{ fontSize: "5.2cqw" }}>{name}</p>
          {title && <p className="font-semibold" style={{ fontSize: "2.6cqw", color: accent }}>{title}</p>}
          {p.line && <p className="leading-snug text-white/90 [text-wrap:pretty]" style={{ fontSize: "2.2cqw" }}>{p.line}</p>}
          {(p.links ?? []).slice(0, 3).filter(Boolean).map((l) => <p key={l} className="truncate text-white/80" style={{ fontSize: "1.8cqw" }}>{l.replace(/^https?:\/\//, "").replace(/\/$/, "")}</p>)}
        </div>
      </div>
    </div>
  );
}

/**
 * The room UI's own view of the stage: exactly what the recording and the stream draw.
 * Standalone: put it where the stage goes. It listens through its own hidden connection (never
 * the host's), so it can't knock anyone out of the room.
 *
 * `onMediaEnded` fires when the intro or outro finishes; answer it with
 * POST /api/host/my-studio/media {action: "stop"} so the stage returns to the people.
 */
export function RoomStage({ muted = true, onMediaEnded, beforeShow, className = "" }: { muted?: boolean; onMediaEnded?: () => void; beforeShow?: boolean; className?: string }) {
  // The host's practice guest, on this view only (it's never in the room).
  const pg = usePractice();
  // While the AI practice guest talks, its face and name, and the speaking ring (approved design, 19 Dec).
  const talk = useTalkingGuest();
  const guest = useMemo(() => (pg.on && !pg.back ? [practiceTile(talk?.face ?? pg.face, talk)] : undefined), [pg.on, pg.back, pg.face, talk?.face, talk?.name, talk?.speaking]);
  const [conn, setConn] = useState<{ url: string; token: string; studioId: number; name: string; lookKey: string } | null>(null);
  useEffect(() => {
    let alive = true;
    void apiRequest("POST", "/api/host/my-studio/preview-token")
      .then((r) => r.json())
      .then((c) => { if (alive) setConn(c); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  return (
    <div className={`relative isolate aspect-video w-full overflow-hidden rounded-2xl bg-[#04102b] ${className}`} data-testid="room-stage">
      <RoomPicture url={conn?.url ?? null} token={conn?.token ?? null} studioId={conn?.studioId} lookKey={conn?.lookKey ?? null} name={conn?.name} muted={muted} onMediaEnded={onMediaEnded} extra={guest} extraCounts={pg.counts} beforeShow={beforeShow} hostView />
    </div>
  );
}
