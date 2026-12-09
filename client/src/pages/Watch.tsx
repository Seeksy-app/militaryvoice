import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { NavBar } from "@/components/NavBar";
import { Button } from "@/components/ui/button";
import { StageGrid, useStageRoom } from "@/components/StageView";
import { WatchSchedule } from "@/components/WatchSchedule";
import { WatchAlex } from "@/components/WatchAlex";
import { apiRequest } from "@/lib/queryClient";
import { CaptionBand, PlayerCaptionControls, useCaptionPrefs } from "@/components/captions/LiveCaptions";
import { Volume2, VolumeX, Radio, Users, CalendarDays } from "lucide-react";

// Where the audience watches, on our own site.
//
// No egress involved: viewers subscribe to the room straight over WebRTC, so
// it's near-instant and costs nothing per extra RTMP destination. Every other
// destination — YouTube, X, Twitch — is in addition to this, never instead.

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;

interface WatchToken {
  configured: boolean;
  meta?: Record<string, unknown>;
  url?: string;
  token?: string;
  eventName?: string;
  studioName?: string;
  status?: string;
}

export default function Watch({ slug }: { slug?: string }) {
  // Browsers refuse to autoplay audio, so everyone arrives muted and taps in.
  const [muted, setMuted] = useState(true);
  // Alex's panel, open or folded to her face; remembered on this browser.
  const [alexOpen, setAlexOpen] = useState(() => { try { return localStorage.getItem("mv-watch-alex") !== "0"; } catch { return true; } });
  const setAlex = (v: boolean) => { setAlexOpen(v); try { localStorage.setItem("mv-watch-alex", v ? "1" : "0"); } catch { /* private window */ } };

  const [studioId] = useState<number | undefined>(() => {
    const v = Number(new URLSearchParams(window.location.search).get("studioId"));
    return Number.isFinite(v) && v > 0 ? v : undefined;
  });

  const embed = new URLSearchParams(window.location.search).get("embed") === "1";

  const { data } = useQuery<WatchToken>({
    queryKey: ["/api/watch/token", slug ?? "featured", studioId ?? 0],
    queryFn: async () => {
      const q = new URLSearchParams({
        ...(slug ? { slug } : {}),
        ...(studioId ? { studioId: String(studioId) } : {}),
      });
      return (await apiRequest("GET", `/api/watch/token?${q}`)).json();
    },
    // A viewer who opens the page early should be let in when the room starts.
    refetchInterval: (q) => (q.state.data?.configured ? false : 20_000),
  });

  const { tiles, meta, connected, caption } = useStageRoom(data?.url ?? null, data?.token ?? null, muted, data?.meta);

  // The badge follows the calendar, not just the studio switch. A studio left
  // on "Live" between events had the page announcing a red LIVE weeks out,
  // next to a card telling people when to come back. Decided against the
  // viewer's own clock, the same way the standby changeover is, so it needs
  // nothing pushed on the day.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const startMs = Date.parse(meta.eventStartAtUtc ?? "");
  const endMs = Date.parse(meta.eventEndAtUtc ?? "");
  const beforeEvent = Number.isFinite(startMs) && now < startMs;
  const afterEvent = Number.isFinite(endMs) && now >= endMs;
  // LIVE whenever the producer has pressed Go live: from that moment the page
  // shows the live stage, so the badge says what viewers are watching (a test
  // before the day included). Rehearsals don't count: until Go live the page
  // shows the pre-show video and says when it starts. After the window, only
  // with someone on stage, so a studio nobody turned off doesn't keep it forever.
  const live =
    (meta.status ?? data?.status) === "Live" &&
    (!afterEvent || tiles.length > 0);
  const startLabel = Number.isFinite(startMs)
    ? new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(startMs))
    : "";
  // The public sees the stage only once the producer has pressed Go live.
  // Until then — rehearsals, sound checks, the studio being set up — the page
  // plays the pre-show video (or the standby clip) and nothing from the room:
  // no faces, no sound, no lower thirds.
  const streaming = (meta.status ?? data?.status) === "Live";
  const shownTiles = streaming ? tiles : [];
  // Before Go live: the welcome over every podcaster's face, rolling (the
  // studio's Starting scene), silent. After the day it's the standby clip again.
  const offAir = { countdownEndsAtUtc: "", bannerTitle: "", bannerSubtitle: "", tickerText: "", stageCardName: "", stageThanks: null, brbOn: false };
  const shownMeta = streaming
    ? meta
    : afterEvent
      ? { ...meta, ...offAir, fallbackPlaying: true, stageMediaPlaying: false }
      : { ...meta, ...offAir, fallbackPlaying: false, stageMediaPlaying: true, stageMediaUrl: "/promo/starting", stageMediaKind: "image" };
  const preShowMusic = !streaming && !afterEvent && !(data && !data.configured);
  const musicRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const a = musicRef.current;
    if (!a) return;
    a.volume = 0.35;
    if (!muted) void a.play().catch(() => {});
  }, [muted, preShowMusic]);
  const onAir = shownTiles.length > 0 || Boolean(shownMeta.fallbackPlaying && (meta.preVideoUrl || meta.fallbackVideoUrl));

  // Live captions (Andrew, 30 Nov): our own band, which each viewer turns on or off and sizes, unless the host burns
  // them into the picture (then the frame carries them and there's nothing to turn off). The CC button waits for the
  // first line, so a show with captions off, or no captioner in the room, never shows a dead button.
  const cc = useCaptionPrefs();
  const [heard, setHeard] = useState(false);
  useEffect(() => { if (streaming && caption?.text) setHeard(true); }, [streaming, caption?.text]);
  const ownCaptions = streaming && meta.captionsWatch !== false && meta.captionsBurn !== true;

  useEffect(() => {
    document.title = `Watch — ${data?.eventName ?? "MilitaryVoices.io"}`;
  }, [data?.eventName]);

  return (
    <div className={embed ? "bg-[#04102b] text-white overflow-hidden" : "min-h-screen bg-[#04102b] text-white"}>
      {!embed && <NavBar />}

      {/* Wide: the show uses the screen, not a column in the middle of it. */}
      <div className={embed ? "p-0" : "mx-auto w-full max-w-[1800px] px-4 py-6 sm:px-8"}>
        {!embed && (
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl" style={HEADLINE_FONT}>
                {data?.eventName ?? "Live"}
              </h1>
              <p className="mt-1 text-sm text-white/55">
                {data?.studioName ?? "Main studio"}
                {connected ? "" : " · connecting…"}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {live ? (
                <span className="inline-flex items-center gap-2 rounded-full bg-[#ED1C24] px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.14em]" data-testid="badge-watch-live">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> Live
                </span>
              ) : beforeEvent && startLabel ? (
                <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-white/70" data-testid="badge-watch-upcoming">
                  <CalendarDays className="h-3 w-3" /> Starts {startLabel}
                </span>
              ) : (
                <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-white/70" data-testid="badge-watch-offair">
                  <Radio className="h-3 w-3" /> Off air
                </span>
              )}
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 rounded-full border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                onClick={() => setMuted((v) => !v)}
                data-testid="button-watch-sound"
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                {muted ? "Sound off" : "Sound on"}
              </Button>
            </div>
          </div>
        )}

        {/* The stage, with Alex beside it (below it on a phone). */}
        <div className={embed ? "" : `mt-5 grid items-start gap-4 ${alexOpen ? "lg:grid-cols-[minmax(0,1fr)_20rem]" : ""}`}>
        <div className={`relative w-full overflow-hidden bg-[#000741] ${embed ? "h-full aspect-video" : "aspect-video rounded-2xl border border-white/12 shadow-2xl"}`}>
          {data && !data.configured ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-4 px-6 text-center">
              <img src="/logo-wave.png?v=2" alt="" className="h-16 w-auto opacity-80" />
              <p className="text-xl font-semibold text-white/85" style={HEADLINE_FONT}>
                Nothing on air right now
              </p>
              <p className="max-w-md text-sm text-white/50">
                This page comes to life when the studio opens. Leave it up — it'll start on its own.
              </p>
            </div>
          ) : (
            <StageGrid tiles={shownTiles} meta={shownMeta} muted={muted} idleTitle={data?.eventName} caption={streaming ? caption : null} />
          )}

          {ownCaptions && cc.on && <CaptionBand caption={caption} size={cc.size} />}

          {muted && onAir && (
            <button
              type="button"
              onClick={() => setMuted(false)}
              className="absolute inset-0 flex items-center justify-center bg-black/45 backdrop-blur-[2px] transition-colors hover:bg-black/35"
              data-testid="button-watch-unmute"
            >
              <span className="flex items-center gap-2.5 rounded-full bg-[#F0A71F] px-6 py-3 text-base font-semibold text-[#1a1200] shadow-xl">
                <Volume2 className="h-5 w-5" /> Tap for sound
              </span>
            </button>
          )}
          {ownCaptions && heard && <PlayerCaptionControls {...cc} />}
        </div>
        {!embed && <WatchAlex open={alexOpen} onOpen={() => setAlex(true)} onClose={() => setAlex(false)} />}
        </div>
        {/* Music under the welcome card before the show, never on the live stage. */}
        {preShowMusic && <audio ref={musicRef} src="/api/public/watch-music" autoPlay loop muted={muted} preload="none" />}

        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-white/55">
          <span className="inline-flex items-center gap-1.5">
            <Users className="h-4 w-4 text-[#F0A71F]" /> {shownTiles.length} on stage
          </span>
          <span>Also going out to our channels — follow along wherever you prefer.</span>
        </div>

        {/* The guide is for people planning around the day; an embed is a
            player dropped into someone else's page and has no room for it. */}
        {!embed && <WatchSchedule slug={slug} />}
      </div>
    </div>
  );
}
