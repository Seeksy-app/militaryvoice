import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { TIP_TEXT, useLookCheck, type LookTip } from "@/components/room/lookCheck";
import { blurNote, readBlur, saveBlur, useBlur, type BlurState } from "@/components/room/blur";
import { FRAMING_TIPS, FramingGuide, MicStatus, ScanSweep, mediaProblem } from "@/components/room/CheckIn";
import { BlockedHelp, blockedKinds, type Blocked } from "@/components/room/blocked";
import { useAudioTest } from "@/components/room/audioTest";
import { useCompactHelp, useHideHelpOnPhone } from "@/lib/helpPlacement";
import { PRACTICE_NAME, practice, usePractice } from "@/components/room/practiceGuest";
import { PracticeTalk, endPracticeTalk, practiceCard, usePracticeMe, usePracticePanelOpen, useTalkingGuest } from "@/components/room/PracticeTalk";
import { hushPractice, usePracticeHushed } from "@/components/room/practiceVoice";
import { useStageAway } from "@/components/room/stageAway";
import { startScreenShare } from "@/components/room/screenShare";
import { BrandMark } from "@/components/BrandMark";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  LiveKitRoom, RoomAudioRenderer, VideoTrack, isTrackReference, useChat, useConnectionState, useIsMuted, useIsSpeaking,
  useLocalParticipant, useMediaDeviceSelect, useParticipantAttribute, useParticipants, useRoomContext, useRoomInfo, useSpeakingParticipants, useTracks,
  type TrackReferenceOrPlaceholder,
} from "@livekit/components-react";
import { ConnectionState, DisconnectReason, LocalVideoTrack, Track, type LocalParticipant, type Participant } from "livekit-client";
import {
  ArrowLeft, Check, Circle, Clapperboard, Copy, ExternalLink, Image as ImageIcon, Loader2, LogOut, MessageSquare, Mic, MicOff, MonitorUp, MoreHorizontal, NotebookPen, Presentation,
  ArrowDownToLine, ArrowUpToLine, Headphones, RotateCw, ChevronLeft, ChevronRight, LayoutDashboard, Lightbulb, Music, Type, Palette, Pause, Play, Plus, RotateCcw, Settings, Square, UserCheck, UserMinus, UserPlus, UserRound, Users, Video, VideoOff, Volume2, X, } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { StudioRoleContext, readCohostKey, saveCohostKey, startCohostFetch, stopCohostFetch, useIsHost, useStudioRole, type StudioRole } from "@/lib/cohost";
import { clearStudioReturn, markStudioReturn, saveStudioSetup, takeStudioReturn } from "@/lib/studioReturn";
import { StudioCaptions } from "@/components/captions/LiveCaptions";
import { useToast } from "@/hooks/use-toast";
import { BACKGROUNDS, LIMITS, PRESENT_NAME, bgCss, isClipScene, isPresenting, sceneLive, useRoomKit, type Asset, type Playing, type RoomKit, type Scene } from "@/components/room/look";
import { closeClipSound, stageCopies, useClipSound, useStageClipElement, warmClipSound, type StageClip } from "@/components/room/clipSound";
import { LayoutPicker, ScenesPanel } from "@/components/room/ScenesPanel";
import { SaveSetupDialog, SetupMenuButton, StudioTitle, TemplatesDialog, useStudioNames } from "@/components/room/Setups";
import { ScheduleControl } from "@/components/room/SchedulePopover";
import { LookPanel } from "@/components/room/LookPanel";
import { MediaPanel, SoundsPanel } from "@/components/room/MediaPanel";
import { BannersPanel } from "@/components/room/BannersPanel";
import { StarterCard, TipsPanel, TipsSwitch } from "@/components/room/TipsPanel";
import { StylePanel } from "@/components/room/StylePanel";
import { PhoneStudio } from "@/components/room/PhoneStudio";
import { LayoutEditor } from "@/components/room/LayoutEditor";
import { MarkClip } from "@/components/room/MarkClip";
import { SavingRecording } from "@/components/room/SavingRecording";
import { CameraTracksBox, type StudioTracks } from "@/components/tracks/SeparateTracks";
import { ShowPanel } from "@/components/room/ShowPanel";
import { AddDestinationSheet, DestinationBar, manyDests, anyDestinationOn } from "@/components/room/Destinations";
import { CopyLinkButton } from "@/components/WatchLink";
import { RoomStage } from "@/components/RoomStage";
import { YoutubeKeyForm, useYoutubeKey, useYoutubeConnectResult, youtubeConnectHref } from "@/components/ConnectYoutube";
import { GoLiveLinkedinRow, linkedinOn, useLinkedin, useLinkedinConnectResult } from "@/components/ConnectLinkedin";
import { NotesSwapLine, PrompterNews, PrompterOverlay, PrompterSwitch, ScriptsBar, notesStudioChanged, useOpenAsScript, usePrompter, useStudioNotes, type NotesSync } from "@/components/room/Teleprompter";
import { pdfToPictures, useDeck } from "@/components/room/slides";
import { NewVersionBar } from "@/components/NewVersionBar";
import { STUDIO_HOURS_KEY, StudioHoursBar } from "@/components/StudioHoursBar";
import { EXTRA_CAMS, addExtraCamera, freeCameras, isExtraCam, stopAllExtraCameras, stopExtraCamera, useExtraCams } from "@/components/room/extraCamera";
import { Select } from "@/components/room/Select";
import { AwayScreen } from "@/components/room/AwayScreen";
import { BackstageGuard } from "@/components/room/backstageGuard";

/** The room is light in both themes, so always the light logo file. */
const DASHBOARD = "/host/dashboard";
/** The Studios page: where the owner lands on leaving a studio. */
const STUDIOS = "/host/dashboard/studio";
const Logo = ({ className }: { className: string }) => <img src="/logo-lockup.png?v=5" alt="MilitaryVoices.io" className={`w-auto ${className}`} />;

/**
 * Your room (phase 1 of the Restream-style studio, 20 Nov 2026). Set up first:
 * your picture, your mic, your name. Going in starts nothing. Inside: the stage,
 * layouts, the people strip, a labeled control bar, and a side panel with
 * People, Notes, Recording and Chat. Go live opens a sheet: your Library is
 * always on, plus YouTube and any streaming key.
 *
 * Phase 2 (20 Nov, mockup v8): scenes on the left, "Your look" on the right, and the stage
 * follows the scene on air. It switches on by itself when the server sends `look` (Podcasting's
 * API); until then the room stays phase 1, a plain grid like the recording, with no layout picker
 * (Andrew: "go, hide layouts").
 */
type Studio = { you?: string; studioName?: string; showTitle?: string; shows?: { id: number; title: string }[]; showId?: number | null; id: number; name: string; inviteLink: string; recording: { since: string } | null; live: { since: string; watchUrl: string } | null; youtube: boolean; youtubeOn: boolean; youtubeKey?: string; youtubeLegacy?: boolean; livePage?: { on: boolean; url: string }; streams: { id: string; name: string; on: boolean }[]; ready: boolean; canRecord: boolean; v3?: boolean;
  /** Co-hosts (22 Dec): who's asking, and the host's list for Make co-host / Remove co-host. */
  role?: "host" | "cohost"; cohost?: { on: boolean; list: { identity: string; name: string }[] };
  /** Live captions (23 Dec): the host's switch; locked while it can't change (a co-host, or recording or live). */
  captions?: { on: boolean; watch: boolean; burn: boolean; locked: boolean };
  /** Separate tracks (22 Dec, Pro): on = this account gets a file per person; video = the camera box beside Record. */
  tracks?: StudioTracks };
type Conn = { url: string; token: string; name: string; cohost?: boolean };
type Setup = { name: string; title: string; mic: boolean; cam: boolean; micId?: string; camId?: string };
type Tab = "show" | "look" | "banners" | "media" | "style" | "sounds" | "tips" | "people" | "notes" | "chat";
/** Studio v2 (26 Nov): the panels that only exist with STUDIO_V3. */
const V3_TABS: Tab[] = ["show", "banners", "media", "style", "sounds", "tips"];

const NAVY = "#053877";
/** Mark a clip stays hidden until Podcasting's POST /api/host/my-studio/mark is on main. */
const MARK_CLIP = true;
/** The approved mockup (v8) is set in Inter; the rest of the site isn't, so the room loads it itself. */
const INTER = "'Inter', 'General Sans', system-ui, sans-serif";
function useInter() {
  useEffect(() => {
    if (document.getElementById("font-inter")) return;
    const l = document.createElement("link");
    l.id = "font-inter";
    l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap";
    document.head.appendChild(l);
  }, []);
}
/** The studio's sound and music player (Engineering, phase 3): heard by everyone, never shown or counted. */
const isPlayer = (p: Participant) => p.identity.startsWith("player-") || p.attributes?.role === "player";
const say = (e: unknown) => ((e as Error).message ?? "").replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, "") || "Try again in a moment.";
const clock = (since: string, now: number) => { const s = Math.max(0, Math.floor((now - Date.parse(since)) / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s % 60).padStart(2, "0")}`; };
/**
 * How each person shows on stage in this studio, kept in this browser so it stays the way they left it
 * (Andrew, 24 Nov: "let them toggle their icon on and off… where can we edit that to show or not show?").
 * The host's key is "own", a guest's their invite.
 */
type MyStage = { name?: string; showName?: boolean };
const meKeyOf = (invite?: string) => `mv-studio-me:${invite || "own"}`;
function readMe(key: string): MyStage {
  try { return JSON.parse(window.localStorage.getItem(key) || "{}") as MyStage; } catch { return {}; }
}
function saveMe(key: string, patch: MyStage) {
  try { window.localStorage.setItem(key, JSON.stringify({ ...readMe(key), ...patch })); } catch { /* private mode: it still works for this visit */ }
}

const initials = (n: string) => n.trim().split(/\s+/).map((w) => w[0] ?? "").slice(0, 2).join("").toUpperCase() || "?";
const today = () => new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" });
const useNow = () => { const [now, setNow] = useState(Date.now()); useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []); return now; };

export default function MyStudio({ invite }: { invite?: string }) {
  const owner = !invite;
  const { toast } = useToast();
  useInter();
  // Back from Connect YouTube / LinkedIn pressed inside the studio: straight back in (read before the toasts clear the URL).
  const [resume] = useState(() => (owner ? takeStudioReturn<Setup>() : null));
  const [resuming, setResuming] = useState(!!resume);
  useYoutubeConnectResult();
  useLinkedinConnectResult();
  const [conn, setConn] = useState<Conn | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [left, setLeft] = useState(false);
  const [removed, setRemoved] = useState(false);
  // An invitation for one of the host's shows carries ?show=<id>: the room greets the guest with that show's name.
  const forShow = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("show") ?? "" : "";
  // The host's show pick (?show=, or the entry screen's Show picker); the server remembers it.
  const pick = useRef(forShow);
  // The Show card changed the show (29 Nov): stop asking for the one we opened on, or the next poll switches it back.
  const clearPick = useCallback(() => { pick.current = ""; }, []);
  const guestInfo = useQuery<{ name: string; tracks?: { video: boolean } }>({ queryKey: ["/api/my-studio/invite", invite, forShow], enabled: !owner, queryFn: async () => (await apiRequest("GET", `/api/my-studio/invite/${invite}${/^\d+$/.test(forShow) ? `?show=${forShow}` : ""}`)).json(), retry: false });
  // The host's studio opened for one of their shows (?show=<id>) takes that show's name, icon and recording title.
  const studio = useQuery<Studio>({ queryKey: ["/api/host/my-studio"], enabled: owner, queryFn: async () => (await apiRequest("GET", `/api/host/my-studio${/^\d+$/.test(pick.current) ? `?show=${pick.current}` : ""}`)).json(), retry: false, refetchInterval: conn ? 8000 : false });
  const roomName = (owner ? studio.data?.name : guestInfo.data?.name) || "";
  // In the room: the studio it's in gets its row on the Studios page now (a draft until it's named). Visiting the
  // Studios page alone makes none (28 Nov). Once per entry; it never changes the look.
  const entered = useQueryClient();
  useEffect(() => {
    if (!owner || !conn) return;
    apiRequest("POST", "/api/host/my-studio/setups/enter").then(() => { notesStudioChanged(); return entered.invalidateQueries({ queryKey: ["/api/host/my-studio/setups"] }); }).catch(() => {});
  }, [owner, conn]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!resume) return;
    clearStudioReturn();
    void (async () => {
      try {
        const r = await apiRequest("POST", "/api/host/my-studio/token", { name: resume.setup.name });
        const c = (await r.json()) as Conn;
        // Just connected YouTube: switch it on, since that's why they pressed Connect in Go live.
        if (resume.provider === "youtube" && resume.result === "connected") {
          await apiRequest("PATCH", "/api/host/my-studio", { youtubeOn: true }).then((x) => x.json()).then((x) => entered.setQueryData(["/api/host/my-studio"], x)).catch(() => {});
        }
        setConn(c); setSetup(resume.setup);
      } catch { /* the entry screen, as before */ }
      finally { setResuming(false); }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (left) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#f3f4f7] p-6 text-center text-[#101828]">
        <Logo className="h-12" />
        <p className="mt-4 text-2xl font-bold">{owner ? "You've left your studio" : removed ? "The host removed you from the studio" : "Thanks for joining"}</p>
        {owner ? (
          <>
            <p className="max-w-md text-[#475467]">Anything you recorded is on its way to your Library, ready for clips.</p>
            <a href={DASHBOARD} className="mt-2 flex h-14 w-full max-w-xs items-center justify-center gap-2 rounded-xl text-[17px] font-bold text-white shadow-[0_4px_12px_rgba(5,56,119,0.28)]" style={{ background: NAVY }} data-testid="left-dashboard"><ArrowLeft className="h-5 w-5" /> Back to your dashboard</a>
            <div className="flex flex-wrap justify-center gap-3">
              <button type="button" onClick={() => { setLeft(false); setConn(null); }} className="h-11 rounded-xl border border-[#d0d5dd] bg-white px-5 font-semibold">Go back in</button>
              <a href="/host/dashboard/library" className="flex h-11 items-center rounded-xl border border-[#d0d5dd] bg-white px-5 font-semibold">Open your Library</a>
            </div>
          </>
        ) : (
          <>
            <p className="max-w-md text-[#475467]">{removed ? "You're no longer in the studio or the show. If that was a mistake, ask the host." : "You've left the studio. You can close this tab."}</p>
            <div className="flex flex-wrap justify-center gap-3">
              {!removed && <button type="button" onClick={() => { setLeft(false); setConn(null); }} className="h-11 rounded-xl border border-[#d0d5dd] bg-white px-5 font-semibold" data-testid="left-rejoin">Join again</button>}
              <a href="/" className="flex h-11 items-center rounded-xl px-5 font-semibold text-white" style={{ background: NAVY }}>Go to MilitaryVoices.io</a>
            </div>
          </>
        )}
      </div>
    );
  }

  // No "How do you want to start?" page (Andrew, 27 Nov: "Build A (rows)"): the studio opens as it was left. Saved
  // studios are opened from the dashboard's Studio page, which loads one before coming here.
  if (resuming && (!conn || !setup)) {
    return <div className="flex min-h-screen items-center justify-center gap-2 bg-[#f3f4f7] text-[15px] font-semibold text-[#475467]" data-testid="studio-resuming"><Loader2 className="h-5 w-5 animate-spin" /> Taking you back to your studio…</div>;
  }
  if (!conn || !setup) {
    const blocked = owner ? (studio.error ? "Sign in to open your studio." : "") : guestInfo.error ? say(guestInfo.error) : "";
    return (
      <SetupScreen
        owner={owner}
        roomName={roomName}
        cameraTracks={!owner && guestInfo.data?.tracks?.video === true}
        blocked={blocked}
        defaultName={readMe(meKeyOf(invite)).name || (owner ? studio.data?.you ?? "" : "")}
        onEnter={async (s) => {
          if (s.name.trim()) saveMe(meKeyOf(invite), { name: s.name.trim().slice(0, 60) });
          if (owner) saveStudioSetup(s);
          const r = owner
            ? await apiRequest("POST", "/api/host/my-studio/token", { name: s.name })
            : await apiRequest("POST", `/api/my-studio/invite/${invite}/token`, { name: s.name, ...(readCohostKey(invite!) ? { cohostKey: readCohostKey(invite!) } : {}) });
          const c = (await r.json()) as Conn;
          // Back in as a co-host only when the server says the seat is still theirs; otherwise a plain guest.
          if (!owner && !c.cohost) saveCohostKey(invite!, "");
          setConn(c);
          setSetup(s);
        }}
      />
    );
  }

  return (
    <LiveKitRoom
      serverUrl={conn.url}
      token={conn.token}
      connect
      video={setup.cam ? (setup.camId ? { deviceId: setup.camId } : true) : false}
      audio={setup.mic ? (setup.micId ? { deviceId: setup.micId } : true) : false}
      onDisconnected={(why) => {
        void stopAllExtraCameras();
        const out = why === DisconnectReason.PARTICIPANT_REMOVED;
        // The owner leaving lands back on the Studio start, the camera check (Andrew, 26 Nov: "it should just take me
        // back to the start point of Studio, not back to the dashboard"). Guests still get their goodbye.
        if (owner && !out) {
          setConn(null); setSetup(null);
          void studio.refetch();
          toast({ title: "You've left your studio", description: "Anything you recorded is on its way to your Library, ready for clips." });
          return;
        }
        setRemoved(out); setLeft(true);
      }}
      style={{ height: "100dvh" }}
    >
      <RoomAudioRenderer />
      <BackstageGuard />
      {owner
        ? <HostRole studio={studio.data}><StudioFrame owner roomName={conn.name} studio={studio.data} title={setup.title} meKey={meKeyOf(invite)} onShow={clearPick} reopenGoLive={!!resume} /></HostRole>
        : <GuestRoom invite={invite!} conn={conn} title={setup.title} meKey={meKeyOf(invite)} />}
    </LiveKitRoom>
  );
}

/* ───────────────────────── Co-hosts ───────────────────────── */

/**
 * The host's side (22 Dec): with co-hosts on for their studio, Make co-host / Remove co-host on a guest's ⋯ menu and
 * their People row. POST /api/host/my-studio/cohost {identity, on} → {cohosts}; the room marks the guest cohost "1".
 */
function HostRole({ studio, children }: { studio?: Studio; children: ReactNode }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const list = studio?.cohost?.list;
  const value = useMemo<StudioRole>(() => ({
    cohost: false,
    show: "",
    canMake: !!studio?.cohost?.on,
    ids: new Set((list ?? []).map((c) => c.identity)),
    set: async (identity, name, on) => {
      const first = name.split(/\s+/)[0] || "They";
      try {
        const r = (await (await apiRequest("POST", "/api/host/my-studio/cohost", { identity, on })).json()) as { cohosts: { identity: string; name: string }[] };
        qc.setQueryData<Studio>(["/api/host/my-studio"], (s) => (s ? { ...s, cohost: { on: s.cohost?.on ?? true, list: r.cohosts } } : s));
        toast(on ? { title: `${first} is a co-host now`, description: "They can run the studio with you." } : { title: `${first} is a guest again` });
      } catch (e) {
        toast({ title: on ? `Couldn't make ${first} co-host` : `Couldn't change ${first} back to a guest`, description: say(e), variant: "destructive" });
      }
    },
  }), [studio?.cohost?.on, list, qc, toast]);
  return <StudioRoleContext.Provider value={value}>{children}</StudioRoleContext.Provider>;
}

/**
 * The guest page. When the host makes this guest co-host (their participant gets cohost "1"), the browser claims the
 * studio's key with its own room token and the screen becomes the host's controls (less the account's). The seat ends
 * when the server answers 401 {cohost:false} or the host takes it away: "You're a guest again." A reconnect keeps it.
 */
function GuestRoom({ invite, conn, title, meKey }: { invite: string; conn: Conn; title: string; meKey: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { localParticipant } = useLocalParticipant();
  const flag = useParticipantAttribute("cohost", { participant: localParticipant }) === "1";
  const [seat, setSeat] = useState<{ key: string; show: string } | null>(() => (conn.cohost && readCohostKey(invite) ? { key: readCohostKey(invite), show: "" } : null));
  const [armed, setArmed] = useState(false);
  // The room only says "not co-host" after it has said "co-host" once (attributes arrive a moment after joining).
  const seen = useRef(false);
  const claiming = useRef(false);
  // After a seat ends, no claim again until the host makes them co-host afresh (the room says "not co-host", then "co-host").
  const ended = useRef(false);
  const over = useCallback((quiet = false) => {
    stopCohostFetch();
    saveCohostKey(invite, "");
    seen.current = false;
    ended.current = true;
    setArmed(false);
    setSeat(null);
    qc.removeQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith("/api/host/") });
    if (!quiet) toast({ title: "You're a guest again.", description: "The host runs the studio now." });
  }, [invite, qc, toast]);

  useEffect(() => {
    if (flag) seen.current = true;
    else ended.current = false;
    if (flag && !seat && !claiming.current && !ended.current) {
      claiming.current = true;
      void (async () => {
        try {
          let r: { key: string; studioId: number; show: string } | null = null;
          for (let i = 0; i < 2 && !r; i++) {
            try { r = await (await apiRequest("POST", `/api/my-studio/invite/${invite}/cohost`, { token: conn.token })).json(); }
            catch (e) {
              // The seat is written a moment before the room says so: one more try a second later.
              if ((e as { status?: number }).status === 403 && i === 0) { await new Promise((ok) => window.setTimeout(ok, 1000)); continue; }
              throw e;
            }
          }
          if (!r?.key) return;
          saveCohostKey(invite, r.key);
          setSeat({ key: r.key, show: r.show || "" });
          toast({ title: r.show ? `You're co-hosting ${r.show}` : "You're a co-host now", description: "You can run the studio with the host." });
        } catch { /* still a guest; the next change from the host tries again */ }
        finally { claiming.current = false; }
      })();
    }
    if (!flag && seen.current && seat) over();
  }, [flag, seat, invite, conn.token, over, toast]);

  // The key rides on the host's studio routes while co-hosting, and comes off on leaving.
  useLayoutEffect(() => {
    if (!seat) return;
    startCohostFetch(seat.key, () => over());
    setArmed(true);
    return () => { stopCohostFetch(); setArmed(false); };
  }, [seat, over]);

  const studio = useQuery<Studio>({ queryKey: ["/api/host/my-studio"], enabled: !!seat && armed, queryFn: async () => (await apiRequest("GET", "/api/host/my-studio")).json(), retry: false, refetchInterval: 8000 });
  const data = seat && armed && studio.data?.role === "cohost" ? studio.data : undefined;
  const show = seat?.show || data?.showTitle || data?.name || "";
  const value = useMemo<StudioRole>(() => ({ cohost: true, show, canMake: false, ids: new Set((data?.cohost?.list ?? []).map((c) => c.identity)), set: async () => {} }), [show, data?.cohost?.list]);
  if (!data) return <StudioFrame key="guest" owner={false} roomName={conn.name} title={title} meKey={meKey} />;
  return <StudioRoleContext.Provider value={value}><StudioFrame key="cohost" owner roomName={conn.name} studio={data} title={title} meKey={meKey} /></StudioRoleContext.Provider>;
}

/* ───────────────────────── Set up ───────────────────────── */

/** A guest is told before they join, when the host saves each person on their own. */
const TRACKS_NOTE = "This studio records each person's sound and camera on their own.";

function SetupScreen({ owner, roomName, cameraTracks, blocked, defaultName, onEnter }: { owner: boolean; roomName: string; /** The host saves each person's sound and camera on their own: see TRACKS_NOTE. */ cameraTracks?: boolean; blocked: string; defaultName: string; onEnter: (s: Setup) => Promise<void> }) {
  const [name, setName] = useState(defaultName);
  const [title, setTitle] = useState("");
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [micId, setMicId] = useState<string>();
  const [camId, setCamId] = useState<string>();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState(false);
  const [problem, setProblem] = useState("");
  // The browser (or the computer) blocks the camera or mic: the exact steps to unblock it, as on the Radio (PM, 10 Dec).
  const [denied, setDenied] = useState<Blocked | null>(null);
  const [again, setAgain] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  // The live mic, for Hear how you sound (no second browser prompt).
  const [micTrack, setMicTrack] = useState<MediaStreamTrack | null>(null);
  // The preview's camera as a LiveKit track, so the same background blur as in the studio can run on it.
  const [preview, setPreview] = useState<LocalVideoTrack | null>(null);
  const [blur, setBlurState] = useState(readBlur);
  const setBlur = (on: boolean) => { setBlurState(on); saveBlur(on); };
  const blurState = useBlur(preview, blur, () => setBlur(false));
  // On a phone the Ask Alex bubble sat on Enter studio, so it stays off at phone width on this screen only (PM, 27 Nov).
  useHideHelpOnPhone();
  useEffect(() => { if (defaultName && !name) setName(defaultName); }, [defaultName]); // eslint-disable-line react-hooks/exhaustive-deps

  // The preview: their camera and mic, with a live level so they can see the mic works.
  useEffect(() => {
    let stop = false, raf = 0;
    let ctx: AudioContext | null = null;
    let cam0: LocalVideoTrack | null = null;
    setLevel(0); setDenied(null);
    if (!mic && !cam) { stream.current = null; return; }
    navigator.mediaDevices?.getUserMedia({ video: cam ? (camId ? { deviceId: { exact: camId } } : true) : false, audio: mic ? (micId ? { deviceId: { exact: micId } } : true) : false })
      .then(async (s) => {
        if (stop) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        setProblem("");
        const vt = s.getVideoTracks()[0];
        if (vt) {
          cam0 = new LocalVideoTrack(vt, undefined, true);
          if (video.current) cam0.attach(video.current);
          setPreview(cam0);
        }
        setDevices(await navigator.mediaDevices.enumerateDevices());
        setMicTrack(s.getAudioTracks()[0] ?? null);
        if (mic && s.getAudioTracks().length) {
          ctx = new AudioContext();
          const an = ctx.createAnalyser();
          an.fftSize = 512;
          ctx.createMediaStreamSource(s).connect(an);
          const buf = new Uint8Array(an.fftSize);
          const tick = () => {
            an.getByteTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i++) sum += ((buf[i] - 128) / 128) ** 2;
            const l = Math.min(1, Math.sqrt(sum / buf.length) * 4);
            setLevel(l);
            if (l > 0.12) setHeard(true);
            raf = requestAnimationFrame(tick);
          };
          tick();
        }
      })
      .catch((e: Error) => {
        setProblem(mediaProblem(e));
        if (e.name === "NotAllowedError") void blockedKinds(mic, cam, e).then((b) => { if (!stop) setDenied(b); });
      });
    return () => {
      stop = true; cancelAnimationFrame(raf); void ctx?.close();
      const t = cam0;
      setPreview(null);
      setMicTrack(null);
      if (t) void t.stopProcessor().catch(() => {}).finally(() => t.detach());
      stream.current?.getTracks().forEach((x) => x.stop()); stream.current = null;
    };
  }, [mic, cam, micId, camId, again]);

  const cams = devices.filter((d) => d.kind === "videoinput" && d.deviceId);
  const mics = devices.filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "communications");
  const enter = async () => {
    if (!name.trim()) { setError("Your name, please. It shows under your picture."); document.getElementById("studio-name")?.focus(); return; }
    setBusy(true); setError("");
    stream.current?.getTracks().forEach((t) => t.stop());
    try { await onEnter({ name: name.trim(), title: title.trim(), mic, cam, micId, camId }); }
    catch (e) { setError((e as { status?: number }).status === 401 ? "Sign in to open your studio." : say(e)); setBusy(false); }
  };
  const select = "h-10 rounded-lg border border-[#d0d5dd] bg-white pl-3 text-[13px] text-[#344054]";
  // Look your best (Andrew, 24 Nov; 27 Nov: a 3-second scan, then one honest tip). Worked out in the browser, and it
  // never blocks going in. It scans again for a new camera.
  const look = useLookCheck(video, cam && !problem && !!preview, camId ?? "");
  const scanning = look.status === "scanning";
  // The guide's lines turn green once the head sits right (headroom and eye height), whatever else there is to say.
  const framed = look.status === "ok" && !FRAMING_TIPS.includes(look.tip as LookTip);
  const heading = owner
    ? { eyebrow: roomName || "Your studio", title: "Set up your studio", text: "Check your picture and sound. Going in doesn't start anything; you choose when to record and when to go live." }
    : { eyebrow: `You're invited to ${roomName || "a show"}`, title: "Get ready to join", text: "Check your picture and sound. The host brings you in when you join." };

  return (
    <div className="min-h-screen bg-[#f3f4f7] text-[#101828]" data-testid="my-studio-setup" style={{ fontFamily: INTER }}>
      <header className="flex h-14 items-center gap-4 border-b border-[#e4e7ec] bg-white px-4 lg:h-16 lg:px-5">
        {owner ? <a href={DASHBOARD} aria-label="MilitaryVoices.io, back to your dashboard"><Logo className="h-9 lg:h-10" /></a> : <Logo className="h-9 lg:h-10" />}
        {owner && <a href="/host/dashboard/studio" className="ml-auto flex items-center gap-1.5 text-sm font-semibold text-[#475467] hover:text-[#101828]"><ArrowLeft className="h-4 w-4" /> Back to your dashboard</a>}
      </header>
      {blocked ? (
        <div className="mx-auto mt-24 max-w-md rounded-2xl bg-white p-8 text-center shadow-sm">
          <p className="text-lg font-semibold">{blocked}</p>
          {owner && <a href="/host/dashboard/studio" className="mt-4 inline-flex h-11 items-center rounded-xl px-5 font-semibold text-white" style={{ background: NAVY }}>Sign in</a>}
        </div>
      ) : (
        // On a phone (PM, 27 Nov: "all above the fold" at 390) the heading sits over the preview, name and title share a
        // row, and the reassurance goes under the button, so Enter studio is on the first screen. A computer is unchanged.
        <main className="mx-auto flex max-w-[1180px] flex-col gap-3 px-4 py-3 lg:flex-row lg:items-start lg:gap-8 lg:px-8 lg:py-10">
          <div className="lg:hidden">
            <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#667085]">{heading.eyebrow}</p>
            <h1 className="text-balance text-[22px] font-bold leading-tight tracking-tight">{heading.title}</h1>
          </div>
          <section className="w-full rounded-2xl bg-white p-3 shadow-[0_8px_24px_rgba(16,24,40,0.08)] sm:p-4 lg:w-[680px] lg:shrink-0">
            <div className="relative aspect-video overflow-hidden rounded-xl bg-[#0b1f4a]">
              <video ref={video} autoPlay muted playsInline className={`h-full w-full -scale-x-100 object-cover ${cam && !problem ? "" : "invisible"}`} />
              {/* The framing guide, hidden while the scan runs; its lines turn green once the head sits right. */}
              {cam && !problem && !scanning && <FramingGuide framed={framed} />}
              {cam && !problem && scanning && <ScanSweep />}
              {(!cam || problem) && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="flex h-28 w-28 items-center justify-center rounded-full bg-[#3a4f80] text-4xl font-bold text-white">{initials(name || "You")}</div>
                </div>
              )}
              <div className="absolute bottom-4 left-4 rounded-full bg-[rgba(5,18,48,0.78)] px-3 py-1.5 text-[13px] font-semibold text-white">{name || "Your name"}{title && <span className="font-medium text-[#9bb6e8]"> · {title}</span>}</div>
              <div className="absolute bottom-4 right-4 flex gap-2">
                <PreviewToggle on={mic} onClick={() => setMic(!mic)} label={mic ? "Turn mic off" : "Turn mic on"}>{mic ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}</PreviewToggle>
                <PreviewToggle on={cam} onClick={() => setCam(!cam)} label={cam ? "Turn camera off" : "Turn camera on"}>{cam ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}</PreviewToggle>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-3 px-1 sm:mt-4">
              <Mic className="h-5 w-5 shrink-0 text-[#475467]" />
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#eaecf0]" aria-hidden>
                <div className="h-full rounded-full bg-[#12b76a] transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
              </div>
              <MicStatus mic={mic} problem={problem} heard={heard} />
            </div>
            {(cams.length > 1 || mics.length > 1) && <div className="mt-2.5 flex flex-wrap items-center gap-2 px-1 sm:mt-3">
              {cams.length > 1 && <Select wrap="min-w-[7.5rem] flex-1" aria-label="Camera" className={select} value={camId ?? ""} onChange={(e) => setCamId(e.target.value || undefined)}><option value="">Camera: default</option>{cams.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Camera"}</option>)}</Select>}
              {mics.length > 1 && <Select wrap="min-w-[7.5rem] flex-1" aria-label="Microphone" className={select} value={micId ?? ""} onChange={(e) => setMicId(e.target.value || undefined)}><option value="">Mic: default</option>{mics.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Microphone"}</option>)}</Select>}
            </div>}
            {problem && !denied && <p className="mt-3 px-1 text-sm font-medium text-[#b42318]">{problem}</p>}
            {denied && (
              <div className="mt-3 rounded-xl border-2 border-[#d92d20] bg-white px-3.5 py-3 text-sm font-semibold text-[#101828]" role="alert" data-testid="studio-blocked">
                <BlockedHelp blocked={denied} />
                <button type="button" onClick={() => setAgain((n) => n + 1)} className="mt-3 inline-flex h-10 w-full items-center justify-center rounded-lg bg-[#053877] px-5 text-sm font-bold text-white hover:bg-[#042c5e] sm:w-auto" data-testid="studio-blocked-retry">Try again</button>
              </div>
            )}
            {look.status === "ok" && (look.tip ? (
              <div className="mt-2.5 flex items-start gap-2.5 rounded-xl border border-[#fedf89] bg-[#fffaeb] px-3.5 py-2.5 sm:mt-3 sm:py-3" data-testid="look-tip" data-tip={look.tip}>
                <span className="mt-px flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-[#f79009] text-[13px] font-bold text-white">!</span>
                <p className="text-balance text-sm font-semibold text-[#93370d]">{TIP_TEXT[look.tip]}</p>
              </div>
            ) : (
              <div className="mt-2.5 flex items-center gap-2.5 rounded-xl border border-[#abefc6] bg-[#ecfdf3] px-3.5 py-2.5 sm:mt-3 sm:py-3" data-testid="look-great">
                <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-[#12b76a] text-white"><Check className="h-3.5 w-3.5" /></span>
                <p className="text-balance text-sm font-semibold text-[#067647]">You look great. Good light, good framing.</p>
              </div>
            ))}
            {/* Two quick checks before going in (Riccoh's feedback, Andrew 19 Dec: "go with proposed"): what's behind you, with
                the blur switch beside it, and how you sound. Neither blocks going in. */}
            {cam && !problem && (
              <CheckRow icon={<ImageIcon className="h-5 w-5" />} title="Look behind you" line="What's in the shot? Tidy, nothing private on show, no bright window behind you." testid="check-background"
                right={<BlurSwitch on={blur} state={blurState} onChange={setBlur} compact />} />
            )}
            <BlurNote state={blurState} />
            {mic && micTrack && <SoundCheck key={micTrack.id} track={micTrack} />}
          </section>

          {/* On a phone this box melts away ("contents") so the button can stay pinned to the bottom of the whole page, in reach
              from the first look: Join sat 13px past the bottom of a 390 screen (PM, 23 Dec). */}
          <section className="max-lg:contents w-full lg:max-w-[420px] lg:pt-2">
            <div className="hidden lg:block">
              <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[#667085]">{heading.eyebrow}</p>
              <h1 className="mt-1 text-balance text-[28px] font-bold leading-tight tracking-tight">{heading.title}</h1>
              <p className="mt-2 text-[15px] leading-relaxed text-[#475467]">{heading.text}</p>
            </div>
            <div className="grid grid-cols-2 gap-3 lg:mt-6 lg:grid-cols-1 lg:gap-4">
              <div className="min-w-0">
                <label className="block text-sm font-semibold" htmlFor="studio-name">Your name on screen</label>
                <input id="studio-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Your name" className="mt-1.5 h-11 w-full scroll-mb-36 rounded-xl border border-[#d0d5dd] bg-white px-3 text-[15px] outline-none focus:border-[#053877] focus:ring-2 focus:ring-[#053877]/15 lg:h-12 lg:px-4" data-testid="studio-name" />
              </div>
              <div className="min-w-0">
                <label className="block text-sm font-semibold" htmlFor="studio-title">Your title <span className="font-normal text-[#667085]">(optional)</span></label>
                <input id="studio-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} placeholder={owner ? "Host" : "e.g. Army veteran"} className="mt-1.5 h-11 w-full rounded-xl border border-[#d0d5dd] bg-white px-3 text-[15px] outline-none focus:border-[#053877] focus:ring-2 focus:ring-[#053877]/15 lg:h-12 lg:px-4" />
              </div>
            </div>
            <div className="max-lg:sticky max-lg:bottom-0 max-lg:z-10 max-lg:-mx-4 max-lg:border-t max-lg:border-[#e4e7ec] max-lg:bg-white max-lg:px-4 max-lg:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-lg:pt-3 lg:mt-6" data-testid="studio-enter-bar">
            {cameraTracks && <p className="mb-3 hidden text-balance text-[13px] leading-relaxed text-[#475467] lg:block" data-testid="guest-camera-note">{TRACKS_NOTE}</p>}
            <button type="button" onClick={() => void enter()} disabled={busy} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[16px] font-bold text-white shadow-[0_4px_12px_rgba(5,56,119,0.28)] disabled:opacity-70" style={{ background: NAVY }} data-testid="studio-enter">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}{owner ? "Enter studio" : "Join"}
            </button>
            {error && <p className="mt-2 text-sm font-medium text-[#b42318] lg:mt-3" role="alert">{error}</p>}
            {/* On a phone under the button, in the bar that stays in view: Join is on the first screen (PM, 23 Dec), and so is this. */}
            {cameraTracks && <p className="mt-2 text-balance text-center text-[12px] leading-snug text-[#475467] lg:hidden" data-testid="guest-camera-note-phone">{TRACKS_NOTE}</p>}
            </div>
            {look.status === "ok" && look.tip && <p className="text-center text-[13px] text-[#667085] lg:mt-2">The tip is only a suggestion. You can go in any time.</p>}
            <p className="text-[13px] leading-relaxed text-[#667085] lg:hidden">{heading.text}</p>
          </section>
        </main>
      )}
    </div>
  );
}

/** One check under the camera on the set-up screen: an icon, what to check, and its control. */
function CheckRow({ icon, title, line, right, testid, children }: { icon: ReactNode; title: string; line: ReactNode; right?: ReactNode; testid: string; children?: ReactNode }) {
  return (
    <div className="mt-2.5 rounded-xl border border-[#e4e7ec] bg-white px-3.5 py-3 sm:mt-3" data-testid={testid}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#f2f4f7] text-[#344054]" aria-hidden>{icon}</span>
        <div className="min-w-[12rem] flex-1">
          <p className="text-sm font-semibold text-[#101828]">{title}</p>
          <div className="text-[13px] text-[#667085] [text-wrap:pretty]">{line}</div>
        </div>
        {right && <div className="ml-auto shrink-0">{right}</div>}
      </div>
      {children}
    </div>
  );
}

/**
 * Hear how you sound (Riccoh: he "wasn't sure his audio was good enough"; Andrew 19 Dec: "go with proposed"): five
 * seconds from the picked mic, played straight back, then "Sound good?". The Radio check-in's test, on this screen's look.
 * The host and guests both get it; nothing is uploaded or kept, and going in works without it.
 */
function SoundCheck({ track }: { track: MediaStreamTrack }) {
  const { state, setState, left, run } = useAudioTest(track);
  const quiet = "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#d0d5dd] bg-white px-3 text-[13px] font-semibold text-[#344054] hover:bg-[#f9fafb]";
  const line = {
    idle: "Record five seconds, then play it back. Headphones stop echo.",
    recording: <span className="flex items-center gap-2 font-semibold text-[#101828]" aria-live="polite"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#d92d20]" />Say a few words… <span className="tabular-nums">{left}</span></span>,
    playing: <span className="flex items-center gap-2 font-semibold text-[#101828]" aria-live="polite"><Play className="h-4 w-4" />Playing it back. This is how you sound.</span>,
    heard: <span className="font-semibold text-[#101828]">Sound good?</span>,
    quiet: <span className="font-semibold text-[#b42318]" role="alert">We couldn't hear you. Pick another mic above, move closer, then try again.</span>,
    good: <span className="flex items-center gap-1.5 font-semibold text-[#067647]"><Check className="h-4 w-4" />You sound good.</span>,
  }[state];
  const right = state === "idle" ? <button type="button" onClick={run} className={quiet} data-testid="sound-check-start"><Play className="h-4 w-4" />Test my sound</button>
    : state === "quiet" ? <button type="button" onClick={run} className={quiet} data-testid="sound-check-again"><RotateCw className="h-4 w-4" />Try again</button>
    : state === "good" ? <button type="button" onClick={run} className="text-[13px] font-semibold text-[#053877] hover:underline" data-testid="sound-check-again">Test again</button>
    : undefined;
  return (
    <CheckRow icon={<Headphones className="h-5 w-5" />} title="Hear how you sound" line={line} right={right} testid="sound-check">
      {state === "heard" && (
        <div className="mt-2.5 flex flex-wrap gap-2 sm:pl-12">
          <button type="button" onClick={() => setState("good")} className="flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-bold text-white sm:flex-none sm:px-4" style={{ background: NAVY }} data-testid="sound-check-good"><Check className="h-4 w-4" />Yes, sounds good</button>
          <button type="button" onClick={run} className={`${quiet} flex-1 justify-center sm:flex-none`} data-testid="sound-check-again"><RotateCw className="h-4 w-4" />Try again</button>
          <p className="w-full text-[12.5px] text-[#667085] [text-wrap:pretty]">Not right? Pick another mic above, move closer, or plug in headphones.</p>
        </div>
      )}
    </CheckRow>
  );
}

/** Blur my background (Andrew, 27 Nov), on the camera check and in the studio's Settings. Kept on this computer. */
function BlurSwitch({ on, state, onChange, compact }: { on: boolean; state: BlurState; onChange: (on: boolean) => void; compact?: boolean }) {
  return (
    <label className={`flex shrink-0 cursor-pointer select-none items-center justify-between ${compact ? "h-10 gap-2 rounded-lg border border-[#d0d5dd] bg-white px-2.5 sm:gap-3 sm:px-3" : "h-11 gap-3 rounded-xl border border-[#d0d5dd] px-3.5"}`} data-testid="blur-switch">
      <span className="flex items-center gap-2 text-[13px] font-semibold text-[#344054]">
        {state === "starting" && on ? <Loader2 className="h-3.5 w-3.5 animate-spin text-[#667085]" /> : null}Blur my background
      </span>
      <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-[#053877]" : "bg-[#d0d5dd]"}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </button>
    </label>
  );
}

function BlurNote({ state }: { state: BlurState }) {
  const note = blurNote(state);
  return note ? <p className="mt-2 px-1 text-[13px] text-[#667085]" data-testid="blur-note">{note}</p> : null;
}

function PreviewToggle({ on, onClick, label, children }: { on: boolean; onClick: () => void; label: string; children: ReactNode }) {
  return <button type="button" onClick={onClick} aria-label={label} title={label} className={`flex h-11 w-11 items-center justify-center rounded-full ${on ? "bg-[rgba(5,18,48,0.7)] text-white hover:bg-[rgba(5,18,48,0.85)]" : "bg-[#d92d20] text-white"}`}>{children}</button>;
}

/* ───────────────────────── In the studio ───────────────────────── */

/**
 * The stage as big as the room allows (Andrew, 22 Nov: "make the viewer a little bit larger"): the column's
 * width, or the height left once the bar, the people row and the controls are counted. It was capped at 768px.
 */
const STAGE_W = "var(--stage-w, min(100%, calc((100dvh - 415px) * 16 / 9)))"; // useStageFit sets --stage-w; the fallback guesses 415px
/** The stage itself: the whole width, or less when the practice talk card stands beside it (TALK_ROOM, 20 Dec). */
const STAGE_ONLY_W = `var(--stage-only, ${STAGE_W})`;
/** The control bar's width as drawn with every button (750px) and a little air: below this it tightens. */
const BAR_FULL = 760;
/** The tightened bar's width (618px) and a little air: below this Teleprompter and Starters go to the rail only. */
const BAR_COMPACT = 630;
const TALK_ROOM = 360; // the talk card's 344px and a 16px gap

/**
 * The stage gets the height that's left (Andrew, 19 Dec: "the bottom of the icons are cut off"). A fixed 415px guess
 * missed rows that come and go (Mark a clip, Starters, Backstage, the hours and new-version bars), so the control bar
 * fell off the bottom. This measures every other row in the stage column and sizes the stage to fit, never under 280px.
 */
function useStageFit() {
  const [col, setCol] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!col) return;
    let raf = 0;
    const px = (v: string) => parseFloat(v) || 0;
    const fit = () => {
      raf = 0;
      const cs = getComputedStyle(col);
      const width = col.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight);
      let used = px(cs.paddingTop) + px(cs.paddingBottom);
      for (const el of Array.from(col.children) as HTMLElement[]) {
        const s = getComputedStyle(el);
        if (s.display === "none" || s.position === "absolute" || s.position === "fixed") continue;
        used += px(s.marginTop) + px(s.marginBottom);
        if (el.dataset.fit !== "stage" && el.dataset.fit !== "gap") used += el.offsetHeight;
      }
      const w = Math.max(Math.min(width, 280), Math.min(width, ((col.clientHeight - used) * 16) / 9));
      // The practice talk card beside the stage (computers, when there's room for a stage of 360px or more): the
      // stage gives up TALK_ROOM, the row under it keeps the full width. data-dock tells the card where to stand.
      const dock = col.dataset.talk === "1" && window.innerWidth >= 1024 && width - TALK_ROOM >= 360;
      const stage = dock ? Math.min(w, width - TALK_ROOM) : w;
      const block = dock ? Math.min(width, stage + TALK_ROOM) : w;
      col.style.setProperty("--stage-w", `${Math.floor(block)}px`);
      col.style.setProperty("--stage-only", `${Math.floor(stage)}px`);
      col.style.setProperty("--talk-room", `${dock ? Math.floor(block) - Math.floor(stage) : 0}px`);
      if (col.dataset.dock !== (dock ? "1" : "0")) col.dataset.dock = dock ? "1" : "0";
    };
    const ask = () => { if (!raf) raf = requestAnimationFrame(fit); };
    const ro = new ResizeObserver(ask);
    const watch = () => { ro.disconnect(); ro.observe(col); for (const el of Array.from(col.children) as HTMLElement[]) if (el.dataset.fit !== "stage") ro.observe(el); };
    const mo = new MutationObserver(() => { watch(); ask(); });
    watch();
    mo.observe(col, { childList: true });
    const ta = new MutationObserver(ask);
    ta.observe(col, { attributes: true, attributeFilter: ["data-talk"] });
    window.addEventListener("resize", ask);
    fit();
    return () => { ro.disconnect(); mo.disconnect(); ta.disconnect(); window.removeEventListener("resize", ask); if (raf) cancelAnimationFrame(raf); };
  }, [col]);
  return setCol;
}

/** Hide the practice guest (Andrew, 19 Dec: "allow users to hide the practice; and have the toggle on/off in Settings").
 *  Kept on this computer; shown until they hide it. Hidden means no card and no menu item. */
const PRACTICE_HIDDEN = "mv-studio-practice-hidden";
const practiceShownSubs = new Set<() => void>();
const practiceShown = {
  get: () => { try { return localStorage.getItem(PRACTICE_HIDDEN) !== "1"; } catch { return true; } },
  set(v: boolean) {
    try { if (v) localStorage.removeItem(PRACTICE_HIDDEN); else localStorage.setItem(PRACTICE_HIDDEN, "1"); } catch { /* private mode: this visit only */ }
    if (!v) { void endPracticeTalk(); practice.set(false); }
    practiceShownSubs.forEach((f) => f());
  },
};
function usePracticeShown() {
  return useSyncExternalStore((f) => { practiceShownSubs.add(f); return () => { practiceShownSubs.delete(f); }; }, practiceShown.get);
}

/** The right panel (Andrew, 24 Nov: "I like the hide panel better", no dragging): a fixed width, a wider icon rail so
 *  every label fits whole, and a "Hide panel" tab on its edge that folds it down to the rail. Kept per computer.
 *  Wider since 24 Dec (Andrew: "we need to make the right rail wider… there are some features that you can't see"). */
const RAIL = { min: 352, floor: 424, width: 520, nav: 96, stage: 520, row: 648, hidden: "mv-studio-panel-hidden" };
function useRailWidth() {
  // Up to 520px, as long as the stage column keeps the 648px that fit a card, Present or invite and the practice guest
  // side by side (STRIP_MIN and the column's edges; Andrew, 19 Dec: that card is always in view). Where the row can't fit
  // them anyway (under ~1280), 424px, and never so wide that the stage column goes under 520px.
  const [vw, setVw] = useState(() => window.innerWidth);
  useEffect(() => { const r = () => setVw(window.innerWidth); window.addEventListener("resize", r); return () => window.removeEventListener("resize", r); }, []);
  const [hidden, setHiddenState] = useState(() => { try { return localStorage.getItem(RAIL.hidden) === "1"; } catch { return false; } });
  const setHidden = useCallback((h: boolean) => { setHiddenState(h); try { localStorage.setItem(RAIL.hidden, h ? "1" : "0"); } catch { /* private window */ } }, []);
  const scenes = vw >= 1536 ? 232 : 208; // the Scenes column's own width
  const open = Math.max(RAIL.min, Math.min(RAIL.width, Math.max(vw - scenes - RAIL.row, Math.min(RAIL.floor, vw - 232 - RAIL.stage))));
  return { width: hidden ? RAIL.nav : open, hidden, setHidden };
}

function HidePanelTab({ hidden, onToggle }: { hidden: boolean; onToggle: () => void }) {
  const label = hidden ? "Show panel" : "Hide panel";
  return (
    <button type="button" onClick={onToggle} aria-label={label} title={label} aria-expanded={!hidden}
      className="absolute -left-[26px] top-1/2 z-20 flex h-16 w-[26px] -translate-y-1/2 items-center justify-center rounded-l-xl border border-r-0 border-[#e4e7ec] bg-white text-[#475467] shadow-[-4px_0_12px_rgba(16,24,40,0.06)] hover:bg-[#f9fafb] hover:text-[#101828]" data-testid="rail-hide">
      {hidden ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
    </button>
  );
}

function StudioFrame({ owner, roomName, studio, title, meKey, onShow, reopenGoLive = false }: { owner: boolean; roomName: string; studio?: Studio; title: string; meKey: string; onShow?: () => void; reopenGoLive?: boolean }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const room = useRoomContext();
  const state = useConnectionState();
  // A co-host runs the studio like the host (owner), less what's the account's: setups, recordings, Connections,
  // where the show goes, practice. `host` is the account's own screen.
  const role = useStudioRole();
  const host = owner && !role.cohost;
  // The studio's name over its show's, as in the Show panel. One name when they're the same.
  const names = useStudioNames(studio?.showTitle || studio?.name || "", host);
  const barName = host ? names.studio || names.show || roomName : roomName;
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled, cameraTrack } = useLocalParticipant();
  const now = useNow();
  // In the room the help bubble is just the face, so it stays off Invite a guest's Copy button (PM, 27 Nov).
  useCompactHelp();
  // Blur my background (27 Nov): set on the camera check, changed in Settings, and run on the camera as it's sent.
  const [blurOn, setBlurOnState] = useState(readBlur);
  const setBlurOn = (on: boolean) => { setBlurOnState(on); saveBlur(on); };
  const blurState = useBlur(cameraTrack?.track instanceof LocalVideoTrack ? cameraTrack.track : null, blurOn, (why) => {
    setBlurOn(false);
    toast({ title: blurNote(why) });
  });
  const [picked, setPicked] = useState<Tab | null>(null);
  const noteKey = owner ? String(studio?.id ?? "mine") : roomName;
  const { text: notes, setText: setNotes, sync: notesSync, ready: notesReady, key: scriptKey, swap: notesSwap, putBack: notesPutBack, closeSwap: notesSwapClose } = useStudioNotes(noteKey, owner && !!studio?.id);
  const openAsScript = useOpenAsScript(scriptKey, notes, setNotes);
  // One name for it (Andrew, 22 Nov: "just put teleprompter on there on the sidebar, and if it's turned on,
  // then maybe turn it green"). Guests have no prompter, so theirs stays Notes.
  const [prompterPrefs] = usePrompter(noteKey);
  const prompterOn = owner && prompterPrefs.on;
  const notesLabel = owner ? "Teleprompter" : "Notes";
  const [sheet, setSheet] = useState(reopenGoLive);
  // Add a destination (25 Nov): from the "+" beside Record, Go live with nothing on, or the Go live sheet.
  const [addDest, setAddDest] = useState(false);
  const [settings, setSettings] = useState(false);
  const rail = useRailWidth();
  // The control bar never runs past the stage column (PM, 22 Dec: "Leave must never be cut off"). It needs 750px as
  // drawn; with Scenes and the panel open a laptop's column has 640px (1280) or 416px (1024). Under BAR_FULL the
  // buttons tighten; under BAR_COMPACT (1024) Teleprompter and Starters leave the bar, since both are in the panel's
  // rail beside it. If even that doesn't fit, the buttons scroll and Leave stays pinned at the end.
  const [barEl, setBarEl] = useState<HTMLDivElement | null>(null);
  const [barFit, setBarFit] = useState<"full" | "compact" | "tight">("full");
  const barCompact = barFit !== "full";
  useEffect(() => {
    const col = barEl?.parentElement;
    if (!col) return;
    const check = () => {
      const cs = getComputedStyle(col);
      const w = col.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      // Below lg, Teleprompter and Starters aren't in the bar and it already fits as drawn: leave it as it was.
      setBarFit(window.innerWidth < 1024 || w >= BAR_FULL ? "full" : w >= BAR_COMPACT ? "compact" : "tight");
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(col);
    return () => ro.disconnect();
  }, [barEl]);
  // Picking a panel always shows it, so a hidden panel never leaves a click doing nothing.
  const setTab = (t: Tab) => { setPicked(t); rail.setHidden(false); };
  const [busy, setBusy] = useState<"" | "rec" | "live">("");
  const hosting = useQuery<{ shows: { show: { artworkUrl?: string } }[] }>({ queryKey: ["/api/host/hosting"], enabled: host, queryFn: async () => (await apiRequest("GET", "/api/host/hosting")).json(), staleTime: 60_000, retry: false });
  const logo = hosting.data?.shows?.find((s) => s.show.artworkUrl)?.show.artworkUrl;

  // Phase 2: the owner's saved look (Podcasting) and what's on air (Engineering, in the room's metadata).
  // With no look from the server, or for guests, the room works as in phase 1.
  const meta = useRoomInfo().metadata;
  const kit = useRoomKit(owner, meta);
  const look = kit.look;
  const editing = owner && !!look;
  // Studio phase 3 (scene types, Media and Style) only when the server says STUDIO_V3 is on.
  const v3 = editing && studio?.v3 === true;
  const scene = sceneLive(look, kit.live);
  // Mark a clip sits above whatever runs along the bottom of the stage: a banner, else the ticker.
  // The layout editor (21 Nov): a scene's ⋯ → Edit layout. It takes the stage column and the right panel until Done or Cancel.
  const [layoutFor, setLayoutFor] = useState<string | null>(null);
  const layoutScene = v3 && layoutFor ? look?.scenes.find((s) => s.id === layoutFor) : undefined;
  // Scenes ⋯ (Andrew, 24 Nov): Start from a template… and Save this setup as….
  const [setupDialog, setSetupDialog] = useState<"" | "template" | "save">("");
  const setupMenu = editing && host ? <SetupMenuButton onTemplate={() => setSetupDialog("template")} onSave={() => setSetupDialog("save")} /> : null;
  // "recording" was a tab until 17 Dec; a remembered pick of it falls back like any other.
  const tab: Tab = picked && (picked as string) !== "recording" && (v3 ? picked !== "look" && (picked !== "tips" || owner) && (picked !== "show" || host) : !V3_TABS.includes(picked)) ? picked : editing ? (v3 ? (host ? "show" : "people") : "look") : "people";

  // Once connected, put the scene on air again so the room carries it (Engineering: call /scene after joining).
  const joined = useRef(false);
  useEffect(() => {
    // A co-host joins a room the host already runs: they never put a scene on air just by arriving.
    if (!editing || !host || joined.current || state !== ConnectionState.Connected || !scene) return;
    joined.current = true;
    kit.toScene(scene.id, true);
  }, [editing, state, scene?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Their title from the set-up screen rides on their participant, so it shows under their name for everyone.
  useEffect(() => {
    if (state === ConnectionState.Connected && title) void localParticipant.setAttributes({ title, displayTitle: title }).catch(() => {});
    // Show name, as they left it last time in this studio.
    if (state === ConnectionState.Connected && readMe(meKey).showName === false) void localParticipant.setAttributes({ showName: "0" }).catch(() => {});
  }, [state, title, localParticipant]);

  const rec = studio?.recording;
  const live = studio?.live;
  const set = (s: Studio) => qc.setQueryData(["/api/host/my-studio"], s);
  // After Stop: Record's place says it's saving until the Library has the file (SavingRecording).
  const [saving, setSaving] = useState<{ since: string; stoppedAt: number } | null>(null);
  const doneSaving = useCallback(() => setSaving(null), []);
  const record = async (on: boolean) => {
    setBusy("rec");
    const was = studio?.recording?.since ?? "";
    try {
      set((await (await apiRequest("POST", "/api/host/my-studio/record", { on })).json()) as Studio);
      if (on) { setSaving(null); toast({ title: host ? "Recording to your Library" : "Recording to the host's Library" }); }
      // A co-host can't see the host's Library, so Record's place just comes back.
      else if (was && host) setSaving({ since: was, stoppedAt: Date.now() });
    } catch (e) { toast({ title: on ? "Couldn't start recording" : "Couldn't stop recording", description: say(e), variant: "destructive" }); }
    finally { setBusy(""); void qc.invalidateQueries({ queryKey: STUDIO_HOURS_KEY }); }
  };
  // The practice guest is never recorded or streamed: Record and Go live ask to take it off first (Andrew, 24 Nov).
  const [askPractice, setAskPractice] = useState<null | "record" | "live">(null);
  useEffect(() => () => practice.set(false), []);
  useEffect(() => { practice.setOnAir(!!rec || !!live); return () => practice.setOnAir(false); }, [!!rec, !!live]); // eslint-disable-line react-hooks/exhaustive-deps
  // Only an on-stage practice guest asks first; one backstage isn't drawn, so it doesn't block (19 Dec).
  const startRecord = () => { if (practice.onStage()) setAskPractice("record"); else void record(true); };
  // Nothing picked to go live to: Go live opens Add a destination instead (the destinations mockup, 25 Nov).
  const goLive = () => {
    if (studio && !anyDestinationOn(studio)) {
      // Where the show goes is the host's (their stream keys and Connections).
      if (host) setAddDest(true);
      else toast({ title: "Nowhere to go live yet", description: "The host picks where the show goes. Ask them to pick one." });
    } else setSheet(true);
  };
  const openLive = () => { if (practice.onStage()) setAskPractice("live"); else goLive(); };
  // End live asks once, and says what happens to the recording (Andrew, 17 Dec, option C: "I would not be sure if it was recording").
  const [endAsk, setEndAsk] = useState(false);
  const endLive = async (stopRecording: boolean) => {
    setEndAsk(false);
    setBusy("live");
    try { set((await (await apiRequest("POST", "/api/host/my-studio/live", { on: false })).json()) as Studio); toast({ title: "You're off the air", description: stopRecording ? undefined : studio?.recording ? "Still recording. Press Stop beside the timer when you're done." : undefined }); }
    catch (e) { toast({ title: "Couldn't end the live show", description: say(e), variant: "destructive" }); setBusy(""); return; }
    setBusy("");
    if (stopRecording && studio?.recording) await record(false);
  };
  const copyInvite = () => {
    if (!studio?.inviteLink) return;
    void navigator.clipboard.writeText(studio.inviteLink).then(() => toast({ title: "Invite link copied", description: "Send it to your guest. They pick a name and they're in." }));
  };
  const share = async () => {
    try {
      // With its sound: a shared browser tab can carry its audio (Chrome's "Share tab audio"), so a
      // video played in a tab is heard in the studio and the recording (Andrew, 24 Nov).
      if (isScreenShareEnabled) await localParticipant.setScreenShareEnabled(false);
      else {
        toast({ title: "Sharing a video?", description: "Pick the browser tab and turn on Share tab audio." });
        // Stays in the studio while sharing (Andrew, 24 Nov): Chrome keeps this tab in front; where a browser
        // still switches, say how to come back.
        const { stays } = await startScreenShare(localParticipant);
        if (!stays) toast({ title: "Come back to this tab to see your studio", description: "Your share stays on air until you press Stop share." });
      }
      // No scene switch (Andrew, 20 Dec: "it should just move everybody over"): the stage itself puts a share in the
      // scene's Media box, or the screen big with the people beside it, and goes back to the scene when it stops.
    }
    catch (e) { if ((e as Error).name !== "NotAllowedError") toast({ title: "Couldn't share your screen", description: say(e), variant: "destructive" }); }
  };
  // Andrew, 21 Nov: Leave never ends a live show on its own. Guests just leave; the owner, while live or
  // recording, chooses to end it and leave, or leave and keep it going (guests carry on).
  const [leaving, setLeaving] = useState(false);
  // Andrew, 21 Nov: "we need an EXIT from studio". The header's exit, the logo and Leave all take the owner to the
  // Studios page, where this studio is on the list (28 Nov: "when you exit a studio, you go back to the studio page,
  // not set up your studio"); guests get their goodbye. All ask first while live or recording.
  const exitTo = useRef<string | null>(null);
  const go = async () => {
    await stopAllExtraCameras();
    await closeClipSound();
    await room.disconnect();
    if (exitTo.current) window.location.assign(exitTo.current);
  };
  const leave = (to?: string) => {
    exitTo.current = to ?? (host ? STUDIOS : null);
    // A co-host leaving never ends the host's show, so they just leave, like a guest.
    if (host && (rec || live)) { setLeaving(true); return; }
    void go();
  };
  const endAndLeave = async () => {
    setLeaving(false);
    if (live) await apiRequest("POST", "/api/host/my-studio/live", { on: false }).catch(() => {});
    if (rec) await apiRequest("POST", "/api/host/my-studio/record", { on: false }).catch(() => {});
    void qc.invalidateQueries({ queryKey: ["/api/host/my-studio"] });
    void go();
  };
  // The owner's exit goes to the Studios page too.
  const exit = () => leave();
  const fitStage = useStageFit();
  // The practice talk card stands beside the stage on a computer, so the stage and its row move over for it (20 Dec).
  const talkOpen = usePracticePanelOpen() && host;

  return (
    <div className="flex h-[100dvh] flex-col bg-[#f3f4f7] text-[#101828]" data-testid="my-studio" style={{ fontFamily: INTER }}>
      {/* A video on stage, heard by everyone in the studio (whatever panel or editor is open). */}
      {editing && <StageClipSound kit={kit} />}
      {/* Top bar */}
      <header className="flex h-16 shrink-0 items-center gap-2 border-b border-[#e4e7ec] bg-white px-3 min-[380px]:px-4 sm:gap-3 lg:gap-3.5 lg:px-5" data-testid="my-studio-bar">
        <button type="button" onClick={exit} className="hidden shrink-0 sm:block" aria-label={owner ? "MilitaryVoices.io, leave to your Studios" : "MilitaryVoices.io, exit the studio"}><Logo className="h-[38px]" /></button>
        <div className="hidden h-7 w-px bg-[#e4e7ec] sm:block" />
        <button type="button" onClick={exit} className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#d0d5dd] bg-white px-2.5 text-[13px] font-semibold text-[#344054] hover:bg-[#f9fafb]" data-testid="my-studio-exit">
          <ArrowLeft className="h-4 w-4" /><span className="hidden lg:inline">Exit studio</span>
        </button>
        {/* On air, a phone's bar is all Record and Live: their Stop and End have to fit. Off air it's the calendar at full tap
            size, with the name beside it once there's room to read it (PM, 23 Dec). */}
        <div className={`min-w-0 max-sm:flex max-sm:items-center max-sm:gap-1 ${owner && (rec || live) ? "max-sm:hidden" : ""}`}>
          {/* The host renames the studio right here (Andrew via PM, 25 Dec). On a narrow phone it's Edit on the Show card. */}
          <StudioTitle name={barName} editable={host && !!studio} className={owner ? "max-[499px]:hidden" : ""} />
          {/* Which show a recording goes to, before Record is pressed (Andrew, 27 Nov: "yes"). From the studio, never typed in. */}
          {/* Then when it's on (28 Nov, studio-schedule-mockup): "Schedule", or the time once it's set. Phones keep only its icon, beside Captions. */}
          <div className="flex min-w-0 items-center max-sm:shrink-0 gap-1.5 text-xs text-[#667085]">
            <p className="hidden truncate sm:block" data-testid="my-studio-for">{[today(), role.cohost ? `You're co-hosting ${role.show}` : host ? names.studio && names.show : "You're a guest"].filter(Boolean).join(" · ")}</p>
            {host && studio && !live && <ScheduleControl lead={<span className="hidden sm:inline" aria-hidden>·</span>} />}
          </div>
        </div>
        {owner && studio && (
          // Two starts, one way per job (Andrew, 22 Nov: "you want to go live, or you want just to record, record and go
          // live"): Record, and Go live (its sheet ticks "Also record to my Library"). Each turns into its own state with its
          // own Stop or End; the old "Record to your Library" pill and "Not live yet" chip are gone.
          <div className="ml-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap min-[380px]:gap-2 sm:gap-2.5">
            {live?.watchUrl && <a href={live.watchUrl} target="_blank" rel="noreferrer" className={`hidden items-center gap-1 text-[13px] font-semibold text-[#053877] underline-offset-2 hover:underline ${host && manyDests(studio) ? "min-[1400px]:flex" : "xl:flex"}`}>Watch <ExternalLink className="h-3.5 w-3.5" /></a>}
            {/* Live captions (Andrew, 30 Nov): two checks and the last line heard. Hidden until the server has the setting. */}
            <StudioCaptions room={room} tight={!!(rec || live)} crowded={host && manyDests(studio)} locked={studio.role === "cohost" ? "The host chooses this." : studio.captions?.locked || rec || live ? "Captions can't be turned on or off during a show. Change it after you stop." : undefined} />
            <button type="button" onClick={copyInvite} aria-label="Invite guests" title="Invite guests" className="hidden h-[42px] items-center gap-2 rounded-xl border border-[#d0d5dd] bg-white px-3 text-sm font-semibold hover:bg-[#f9fafb] lg:flex xl:px-4" data-testid="my-studio-invite"><UserPlus className="h-[18px] w-[18px]" /><span className={host && manyDests(studio) ? "hidden min-[1600px]:inline" : rec || live ? "hidden min-[1400px]:inline" : "hidden xl:inline"}>Invite guests</span></button>
            {/* Where the show goes, just before Record and Go live: each circle one click on or off (25 Nov). */}
            {host && <DestinationBar studio={studio} live={!!live} onAdd={() => setAddDest(true)} />}
            {host && <div className="hidden h-7 w-px bg-[#e4e7ec] sm:block" />}
            {/* Record beside Go live + record (Andrew, 20 Dec: "why is record not located by live+record"): the two starts
                together at the right, after where the show goes. Same buttons and states, the red Recording kept. */}
            {studio.canRecord && !rec && !saving && <CameraTracksBox tracks={studio.tracks} cohost={!host} />}
            <div className="flex shrink-0 items-center" data-testid="my-studio-record-slot">
              {rec ? (
                <div className="flex h-[42px] items-center overflow-hidden rounded-xl bg-[#fef3f2] ring-1 ring-inset ring-[#fecdca]" data-testid="badge-recording">
                  <span className={`flex h-full items-center gap-2 text-sm font-bold tabular-nums text-[#b42318] ${live ? "pl-2.5 pr-1 sm:pl-3.5 sm:pr-3" : "pl-3.5 pr-3"}`} role="status" aria-label={`Recording, ${clock(rec.since, now)}`}>
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#d92d20]" /><span className={live ? "hidden xl:inline" : "hidden sm:inline"}>Recording</span> <span className={live ? "hidden xl:inline" : ""}>{clock(rec.since, now)}</span>
                  </span>
                  {/* Stop is here live or not, now the Recording panel is gone (Andrew, 17 Dec: "we have them at the top"). */}
                  <button type="button" onClick={() => { if (window.confirm(live ? "Stop recording? Your live show keeps going." : "Stop recording? It goes to your Library, ready for clips.")) void record(false); }} disabled={busy !== ""} aria-label="Stop recording" className="flex h-full items-center gap-1.5 border-l border-[#fecdca] px-2.5 text-sm sm:px-3.5 font-bold text-[#b42318] hover:bg-[#fee4e2] disabled:opacity-60" data-testid="my-studio-stop-record">
                    {busy === "rec" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Square className="h-3 w-3 fill-current" />} Stop
                  </button>
                </div>
              ) : saving ? (
                <SavingRecording since={saving.since} stoppedAt={saving.stoppedAt} onDone={doneSaving} />
              ) : studio.canRecord ? (
                <button type="button" onClick={startRecord} disabled={busy !== ""} className="flex h-[42px] items-center gap-2 rounded-xl border border-[#fda29b] bg-white px-3 text-sm sm:px-4 font-bold text-[#b42318] hover:bg-[#fef3f2] disabled:opacity-60" data-testid="my-studio-record">
                  {busy === "rec" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Circle className="h-2.5 w-2.5 fill-current" />} Record
                </button>
              ) : null}
            </div>
            {live ? (
              <div className="flex h-[42px] items-center overflow-hidden rounded-xl bg-[#d92d20] text-white" data-testid="badge-live">
                <span className="flex items-center gap-1 pl-3 pr-2 text-sm font-extrabold tabular-nums sm:pl-4 sm:pr-3" role="status" aria-label={`Live, ${clock(live.since, now)}`}><span className="max-[379px]:hidden">LIVE</span> {clock(live.since, now)}</span>
                <button type="button" onClick={() => setEndAsk(true)} disabled={busy !== ""} aria-label="End live" className="flex h-full items-center gap-1.5 border-l border-white/30 px-2.5 sm:px-3.5 text-sm font-bold hover:bg-[#b42318] disabled:opacity-60" data-testid="my-studio-end-live">
                  {busy === "live" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Square className="h-3 w-3 fill-current" />} <span>End<span className="hidden sm:inline"> live</span></span>
                </button>
              </div>
            ) : (
              <button type="button" onClick={openLive} className="h-[42px] rounded-xl px-3.5 text-sm font-bold text-white min-[380px]:px-5 shadow-[0_4px_12px_rgba(5,56,119,0.28)] sm:px-6" style={{ background: NAVY }} data-testid="my-studio-live">
                {/* Going live records too by default (the window's "Also record to my Library"), so the button says so (option A, 17 Dec). */}
                {studio.canRecord && !rec ? <>Go live<span className="hidden sm:inline"> + record</span></> : "Go live"}
              </button>
            )}
          </div>
        )}
      </header>
      {/* Guests can't see whether the host is recording, so they're told it loads next time they join. */}
      <NewVersionBar strip busy={owner ? !!(rec || live) : true} afterLine={owner ? "Reload after your show." : "It loads next time you join."} />
      {/* Studio hours: the owner's own, never a guest's. */}
      {host && <StudioHoursBar busy={!!(rec || live)} />}
      {owner && studio?.canRecord && !rec && !saving && <CameraTracksBox tracks={studio.tracks} cohost={!host} row />}

      <div className="flex min-h-0 flex-1">
        {editing && <ScenesPanel kit={kit} v3={v3} onEditLayout={v3 ? setLayoutFor : undefined} menu={setupMenu} />}
        {setupDialog === "template" && <TemplatesDialog kit={kit} v3={v3} onClose={() => setSetupDialog("")} />}
        {setupDialog === "save" && <SaveSetupDialog show={studio?.name ?? ""} showId={studio?.showId ?? null} onClose={() => setSetupDialog("")} />}
        {layoutScene ? <LayoutEditor kit={kit} sceneId={layoutScene.id} onClose={() => setLayoutFor(null)} /> : <>
        {/* Stage column */}
        <div ref={fitStage} className="flex min-w-0 flex-1 flex-col items-center px-4 pt-5 lg:px-6" data-testid="my-studio-column" data-talk={talkOpen ? "1" : "0"}>
          {owner ? (
            // The host sees exactly what's recorded and streamed (Engineering's RoomStage); guests keep the plain grid.
            // select-none: a drag or Cmd+A painted Chrome's blue selection over the preview (Andrew's "pale blue wash", 30 Nov).
            <div className="relative shrink-0 select-none rounded-2xl shadow-[0_12px_32px_rgba(16,24,40,0.22)]" style={{ width: STAGE_ONLY_W, marginRight: "var(--talk-room, 0px)" }} data-fit="stage">
              <RoomStage muted beforeShow={!rec && !live} onMediaEnded={() => { if (kit.live.playing) kit.play(null); }} />
              {/* The teleprompter: on this screen only, over the preview; the program is drawn elsewhere. */}
              <PrompterOverlay roomKey={noteKey} text={notes} />
              <SlidesBar kit={kit} />
            </div>
          ) : (
            <Stage kit={kit} scene={scene} fallbackLogo={look ? undefined : logo} title={roomName} />
          )}
          {/* Mark a clip just below the stage, right-aligned (Andrew, 26 Nov: "it's below the stage. It doesn't float
              around on the stage"): never over the video or its frame. */}
          {owner && MARK_CLIP && <ClipRow kit={kit} recording={!!rec} />}
          {owner && <ClipBar kit={kit} />}
          {/* Conversation starters: only what the listener sends, only to the owner, never on air (Studio v2). */}
          {owner && v3 && <div className="w-full shrink-0" style={{ maxWidth: STAGE_W }}><StarterCard /></div>}
          {editing && !v3 && scene && (
            <div className="mt-3 shrink-0" title={`Layout for ${scene.name}`}>
              <LayoutPicker value={scene.layout} onPick={(layout) => kit.change((l) => ({ ...l, scenes: l.scenes.map((s) => (s.id === scene.id ? { ...s, layout } : s)) }))} />
            </div>
          )}
          {v3 && <PhoneStudio kit={kit} airing={!!(rec || live)} onEditLayout={setLayoutFor} menu={setupMenu} show={host ? <ShowPanel showTitle={studio?.showTitle || studio?.name || ""} onShow={onShow} /> : undefined} />}
          <Backstage kit={kit} owner={owner} />
          {owner && <PrompterNews onOpen={() => setTab("notes")} />}
          <PeopleStrip kit={kit} owner={owner} sharing={isScreenShareEnabled} onShare={() => void share()} onInvite={copyInvite} />
          {/* Below lg the bar sits above Ask Alex (bottom right on every page) so nothing is covered. At lg it stands 40px up
              (Andrew, 24 Nov: his dictation bar sits at the bottom of the screen and covered it). */}
          <div className="min-h-0 flex-1" data-fit="gap" aria-hidden />
          <div ref={setBarEl} className={`mb-[calc(84px+env(safe-area-inset-bottom))] mt-3 flex max-w-full shrink-0 items-center gap-0.5 rounded-[18px] border border-[#e4e7ec] bg-white px-1.5 py-2 shadow-[0_8px_24px_rgba(16,24,40,0.1)] ${barFit === "tight" ? "sm:gap-1 sm:px-1.5" : "sm:gap-1.5 sm:px-3"} lg:mb-10`} data-testid="my-studio-controls">
            <div className={`flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${barFit === "full" ? "sm:gap-1.5" : "sm:gap-1"}`} data-testid="bar-buttons">
            <BarButton compact={barCompact} label={isMicrophoneEnabled ? "Mic" : "Muted"} off={!isMicrophoneEnabled} onClick={() => void localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)}>{isMicrophoneEnabled ? <Mic className="h-[22px] w-[22px]" /> : <MicOff className="h-[22px] w-[22px]" />}</BarButton>
            <BarButton compact={barCompact} label={isCameraEnabled ? "Camera" : "Camera off"} off={!isCameraEnabled} onClick={() => void localParticipant.setCameraEnabled(!isCameraEnabled)}>{isCameraEnabled ? <Video className="h-[22px] w-[22px]" /> : <VideoOff className="h-[22px] w-[22px]" />}</BarButton>
            <BarButton compact={barCompact} label={isScreenShareEnabled ? "Stop share" : "Share"} active={isScreenShareEnabled} onClick={() => void share()}><MonitorUp className="h-[22px] w-[22px]" /></BarButton>
            {owner && <BarButton compact={barCompact} label="Invite" onClick={copyInvite}><UserPlus className="h-[22px] w-[22px]" /></BarButton>}
            {/* Notes opens a side panel, which only shows at lg and up. */}
            {barFit !== "tight" && <BarButton compact={barCompact} label={notesLabel} wide={owner ? (barCompact ? "min-w-0 px-1 whitespace-nowrap" : "min-w-[92px] px-2 whitespace-nowrap") : true} active={!rail.hidden && tab === "notes"} green={prompterOn} onClick={() => setTab("notes")}><NotebookPen className="h-[22px] w-[22px]" /></BarButton>}
            <BarButton compact={barCompact} label="Settings" onClick={() => setSettings(true)}><Settings className="h-[22px] w-[22px]" /></BarButton>
            {owner && v3 && barFit !== "tight" && <TipsSwitch onOpen={() => setTab("tips")} />}
            </div>
            <div className="mx-1 h-9 w-px shrink-0 bg-[#e4e7ec]" />
            <button type="button" onClick={() => leave()} className="flex h-[58px] w-[54px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl bg-white text-[11px] font-bold text-[#b42318] shadow-[inset_0_0_0_1.5px_#b42318] hover:bg-[#b42318] hover:text-white sm:w-[76px] sm:text-xs" data-testid="my-studio-leave"><LogOut className="h-[22px] w-[22px]" />Leave</button>
          </div>
        </div>

        {/* Right panel */}
        <aside className="relative hidden shrink-0 border-l border-[#e4e7ec] bg-white lg:flex" style={{ width: rail.width }} data-testid="my-studio-rail">
          <HidePanelTab hidden={rail.hidden} onToggle={() => rail.setHidden(!rail.hidden)} />
          <div className={`min-w-0 flex-1 flex-col ${rail.hidden ? "hidden" : "flex"}`}>
            {tab === "look" && editing && <LookPanel kit={kit} />}
            {tab === "show" && v3 && host && <><p className="border-b border-[#eef0f4] px-4 py-3 text-[15px] font-bold">Show</p><ShowPanel showTitle={studio?.showTitle || studio?.name || ""} onShow={onShow} onPrompter={owner && !!studio?.id && notesReady ? async (name, text) => { await openAsScript(name, text); setTab("notes"); } : undefined} /></>}
            {tab === "banners" && v3 && <BannersPanel kit={kit} />}
            {tab === "media" && v3 && <MediaPanel kit={kit} airing={!!(rec || live)} fallback={logo} />}
            {tab === "style" && v3 && <StylePanel kit={kit} />}
            {tab === "sounds" && v3 && <SoundsPanel kit={kit} />}
            {tab === "tips" && v3 && owner && <TipsPanel />}
            {tab === "people" && <PeoplePanel owner={owner} studio={studio} onCopy={copyInvite} kit={kit} meKey={meKey} showArt={!!logo} />}
            {tab === "notes" && <NotesPanel roomKey={noteKey} text={notes} setText={setNotes} prompter={owner} sync={owner ? notesSync : undefined} ready={notesReady} scriptKey={scriptKey} swapLine={<NotesSwapLine swap={notesSwap} putBack={notesPutBack} close={notesSwapClose} />} />}
            {tab === "chat" && <ChatPanel />}
          </div>
          <nav className={`flex w-[96px] shrink-0 flex-col items-center gap-1 pt-3 ${rail.hidden ? "" : "border-l border-[#eef0f4]"}`} aria-label="Panels">
            {editing && !v3 && <RailButton on={!rail.hidden && tab === "look"} onClick={() => setTab("look")} icon={<Palette className="h-[22px] w-[22px]" />} label="Look" />}
            {/* Studio v2 (Andrew, 26 Nov: "Let's go back to simplicity. StreamYard has it right"): one place per job. */}
            {/* Show first and open on load (Andrew, 26 Nov: "I just don't like it when it starts out just with banners"). */}
            {v3 && host && <RailButton on={!rail.hidden && tab === "show"} onClick={() => setTab("show")} icon={<LayoutDashboard className="h-[22px] w-[22px]" />} label="Show" testId="rail-show" />}
            {v3 && <RailButton on={!rail.hidden && tab === "banners"} onClick={() => setTab("banners")} icon={<Type className="h-[22px] w-[22px]" />} label="Banners" testId="rail-banners" />}
            {v3 && <RailButton on={!rail.hidden && tab === "media"} onClick={() => setTab("media")} icon={<ImageIcon className="h-[22px] w-[22px]" />} label="Media" />}
            {v3 && <RailButton on={!rail.hidden && tab === "style"} onClick={() => setTab("style")} icon={<Palette className="h-[22px] w-[22px]" />} label="Style" />}
            {v3 && <RailButton on={!rail.hidden && tab === "sounds"} onClick={() => setTab("sounds")} icon={<Music className="h-[22px] w-[22px]" />} label="Sounds" testId="rail-sounds" />}
            {v3 && owner && <RailButton on={!rail.hidden && tab === "tips"} onClick={() => setTab("tips")} icon={<Lightbulb className="h-[22px] w-[22px]" />} label="Starters" testId="rail-tips" />}
            <RailButton on={!rail.hidden && tab === "people"} onClick={() => setTab("people")} icon={<Users className="h-[22px] w-[22px]" />} label="People" />
            <RailButton on={!rail.hidden && tab === "notes"} green={prompterOn} onClick={() => setTab("notes")} icon={<NotebookPen className="h-[22px] w-[22px]" />} label={notesLabel} testId="rail-notes" />
            <RailButton on={!rail.hidden && tab === "chat"} onClick={() => setTab("chat")} icon={<MessageSquare className="h-[22px] w-[22px]" />} label="Chat" />
          </nav>
        </aside>
        </>}
      </div>

      {sheet && owner && studio && (host
        ? <GoLiveSheet studio={studio} onClose={() => setSheet(false)} onAdd={() => { setSheet(false); setAddDest(true); }} />
        : <CohostGoLiveSheet studio={studio} onClose={() => setSheet(false)} />)}
      {addDest && host && studio && <AddDestinationSheet studio={studio} onClose={() => setAddDest(false)} />}
      {askPractice && <PracticeAsk what={askPractice} onCancel={() => setAskPractice(null)} onGo={() => { const what = askPractice; setAskPractice(null); void endPracticeTalk(); practice.set(false); if (what === "record") void record(true); else goLive(); }} />}
      {host && <PracticeTalk blocked={rec || live ? "You're recording or live. Practice when the show is over." : null} micId={() => room.getActiveDevice("audioinput")} />}
      {settings && <SettingsSheet owner={host} onClose={() => setSettings(false)} blur={<><BlurSwitch on={blurOn} state={blurState} onChange={setBlurOn} /><BlurNote state={blurState} /></>} />}
      {endAsk && <EndLiveDialog recording={!!rec} onEnd={(stop) => void endLive(stop)} onCancel={() => setEndAsk(false)} />}
      {leaving && <LeaveDialog live={!!live} onEnd={() => void endAndLeave()} onKeep={() => { setLeaving(false); void go(); }} onCancel={() => { exitTo.current = null; setLeaving(false); }} />}
    </div>
  );
}

/** Record or Go live with the practice guest in: take it off first, so what the host sees is what goes out. */
function PracticeAsk({ what, onGo, onCancel }: { what: "record" | "live"; onGo: () => void; onCancel: () => void }) {
  const pg = usePractice();
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onCancel]);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[rgba(16,24,40,0.45)] p-4" onClick={onCancel}>
      <div role="dialog" aria-labelledby="practice-ask" className="w-full max-w-[420px] rounded-2xl bg-white p-6 shadow-[0_24px_48px_rgba(16,24,40,0.25)]" onClick={(e) => e.stopPropagation()} data-testid="practice-ask">
        <div className="flex items-center gap-3">
          <img src={pg.face} alt="" className="h-10 w-10 rounded-full object-cover" />
          <h2 id="practice-ask" className="text-balance text-lg font-bold">Remove the practice guest?</h2>
        </div>
        <p className="mt-2.5 text-sm leading-relaxed text-[#475467]">{pg.name} is only for trying out your scenes, and is never in a recording or a live show.</p>
        <div className="mt-5 flex justify-end gap-2.5">
          <button type="button" onClick={onCancel} className="h-[42px] rounded-xl border border-[#d0d5dd] bg-white px-4 text-sm font-semibold">Cancel</button>
          <button type="button" onClick={onGo} className="h-[42px] rounded-xl px-[18px] text-sm font-bold text-white" style={{ background: NAVY }} data-testid="practice-ask-go">{what === "record" ? "Remove and record" : "Remove and go live"}</button>
        </div>
      </div>
    </div>
  );
}

/** Leaving while live or recording: end it, or keep it going for the people still in the studio. */
/** End live: one question, and what happens to the recording when there is one (17 Dec, option C). */
export function EndLiveDialog({ recording, onEnd, onCancel }: { recording: boolean; onEnd: (stopRecording: boolean) => void; onCancel: () => void }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onCancel]);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[rgba(16,24,40,0.55)] p-4" onClick={onCancel}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="endlive-title" className="w-full max-w-[420px] rounded-2xl bg-white p-6 shadow-[0_24px_48px_rgba(16,24,40,0.28)]" onClick={(e) => e.stopPropagation()} data-testid="endlive-dialog">
        <p id="endlive-title" className="text-balance text-xl font-bold tracking-tight">End the live show?</p>
        <p className="mt-2 text-[14px] leading-relaxed text-[#475467]">{recording ? "You're also recording to your Library." : "Your audience sees the show end."}</p>
        <div className="mt-5 flex flex-col gap-2.5">
          <button type="button" onClick={() => onEnd(true)} className="h-12 rounded-xl bg-[#d92d20] text-[15px] font-bold text-white hover:bg-[#b42318]" data-testid="endlive-end">{recording ? "End live and stop recording" : "End live"}</button>
          {recording && <button type="button" onClick={() => onEnd(false)} className="h-12 rounded-xl border border-[#d0d5dd] bg-white text-[15px] font-bold text-[#344054] hover:bg-[#f9fafb]" data-testid="endlive-keep-recording">End live, keep recording</button>}
          <button type="button" autoFocus onClick={onCancel} className="h-11 rounded-xl text-[15px] font-semibold text-[#475467] hover:bg-[#f2f4f7]" data-testid="endlive-cancel">Cancel</button>
        </div>
      </div>
    </div>
  );
}

export function LeaveDialog({ live, onEnd, onKeep, onCancel }: { live: boolean; onEnd: () => void; onKeep: () => void; onCancel: () => void }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onCancel]);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[rgba(16,24,40,0.55)] p-4" onClick={onCancel}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="leave-title" className="w-full max-w-[420px] rounded-2xl bg-white p-6 shadow-[0_24px_48px_rgba(16,24,40,0.28)]" onClick={(e) => e.stopPropagation()} data-testid="leave-dialog">
        <p id="leave-title" className="text-balance text-xl font-bold tracking-tight">{live ? "You're live. End the show or keep it going?" : "You're recording. Stop or keep it going?"}</p>
        <p className="mt-2 text-[14px] leading-relaxed text-[#475467]">{live ? "If you keep it live, your guests carry on without you. The recording keeps going too." : "If you keep recording, it carries on with your guests until you come back and stop it."}</p>
        <div className="mt-5 flex flex-col gap-2.5">
          <button type="button" onClick={onEnd} className="h-12 rounded-xl bg-[#d92d20] text-[15px] font-bold text-white hover:bg-[#b42318]" data-testid="leave-end">{live ? "End live and leave" : "Stop recording and leave"}</button>
          <button type="button" onClick={onKeep} className="h-12 rounded-xl border border-[#d0d5dd] bg-white text-[15px] font-bold text-[#344054] hover:bg-[#f9fafb]" data-testid="leave-keep">{live ? "Leave, keep it live" : "Leave, keep recording"}</button>
          <button type="button" autoFocus onClick={onCancel} className="h-11 rounded-xl text-[15px] font-semibold text-[#475467] hover:bg-[#f2f4f7]" data-testid="leave-cancel">Cancel</button>
        </div>
      </div>
    </div>
  );
}

/** `wide`: only at lg and up (a side panel opens), at the given width if a string. `green`: something it controls is on. */
function BarButton({ label, onClick, off, active, wide, green, compact, children }: { label: string; onClick: () => void; off?: boolean; active?: boolean; wide?: boolean | string; green?: boolean; compact?: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active || off ? true : undefined} className={`${wide ? "hidden lg:flex" : "flex"} relative h-[58px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl text-center text-[11px] font-semibold leading-tight ${compact ? "" : "sm:text-xs"} ${typeof wide === "string" ? wide : compact ? "w-[54px] px-1 sm:w-auto sm:min-w-[56px] sm:px-1 sm:whitespace-nowrap" : "w-[54px] px-1 sm:w-auto sm:min-w-[76px] sm:px-2 sm:whitespace-nowrap"} ${off ? "bg-[#d92d20] text-white hover:bg-[#b42318]" : active ? "bg-[#053877] text-white hover:bg-[#042b5c]" : "text-[#344054] hover:bg-[#f2f4f7]"}`} data-testid={green ? "bar-prompter-on" : undefined}>
      {green && <span className={`absolute right-2 top-2 h-2 w-2 rounded-full ${active ? "bg-[#17b26a] ring-2 ring-white" : "bg-[#079455]"}`} aria-hidden="true" />}
      {children}{label}{green && <span className="sr-only"> (on)</span>}
    </button>
  );
}

/** `green`: what it opens is on (the teleprompter), with a dot, whether or not its panel is open. */
function RailButton({ on, onClick, icon, label, green, testId }: { on: boolean; onClick: () => void; icon: ReactNode; label: string; green?: boolean; testId?: string }) {
  return (
    <button type="button" onClick={onClick} aria-current={on ? "page" : undefined} className={`relative flex w-[88px] flex-col items-center gap-1 rounded-xl pb-[7px] pt-[9px] text-[11px] ${green ? `bg-[#ecfdf3] text-[#067647] ${on ? "font-bold ring-1 ring-inset ring-[#abefc6]" : "font-semibold hover:bg-[#dcfae6]"}` : on ? "bg-[#eef3fb] font-bold text-[#053877]" : "font-semibold text-[#667085] hover:bg-[#f9fafb]"}`} data-testid={testId} data-on={green ? "yes" : undefined}>
      {green && <span className="absolute right-3 top-2 h-2 w-2 rounded-full bg-[#17b26a]" aria-hidden="true" />}
      {icon}{label}{green && <span className="sr-only"> (on)</span>}
    </button>
  );
}

/* ── The stage and its layouts ── */

function useStageTracks() {
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }, { source: Track.Source.ScreenShare, withPlaceholder: false }], { onlySubscribed: false });
  const cams = tracks.filter((t) => t.source === Track.Source.Camera && !isPlayer(t.participant))
    .sort((a, b) => Number(b.participant.attributes?.role === "host") - Number(a.participant.attributes?.role === "host") || (a.participant.joinedAt?.getTime() ?? 0) - (b.participant.joinedAt?.getTime() ?? 0));
  const screens = tracks.filter((t) => t.source === Track.Source.ScreenShare && !isPlayer(t.participant));
  return { cams, screens };
}

/**
 * The stage as the room sees it: the scene on air (its layout), who's on stage (guests sent
 * backstage aren't), the background, the logo in its corner, any banner and a playing intro or
 * outro. Guests see this one (with no look it's the plain grid); the host sees Engineering's RoomStage.
 */
function Stage({ kit, scene, fallbackLogo, title = "" }: { kit: RoomKit; scene?: Scene; fallbackLogo?: string; title?: string }) {
  const look = kit.look;
  const all = useStageTracks();
  const cams = all.cams.filter((t) => kit.isOnStage(t.participant.identity, t.participant.attributes?.stage));
  const screens = all.screens;
  const layout = scene?.layout ?? "grid";
  const speaking = useSpeakingParticipants();
  const byId = (id: string | null | undefined) => cams.find((t) => t.participant.identity === id);
  const main = byId(speaking[0]?.identity) ?? cams[0];
  const others = cams.filter((t) => t !== main);
  const screen = screens[0];

  let body: ReactNode;
  if (layout === "solo") body = main && <Tile t={main} big />;
  else if (layout === "side") body = <div className="flex h-full gap-3.5">{[main, others[0]].filter(Boolean).map((t) => <div key={key(t!)} className="min-w-0 flex-1"><Tile t={t!} /></div>)}</div>;
  else if (layout === "grid") {
    const all = [...screens, ...cams];
    const cols = Math.ceil(Math.sqrt(all.length || 1));
    body = <div className="grid h-full gap-2.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))`, gridAutoRows: "minmax(0,1fr)" }}>{all.map((t) => <Tile key={key(t)} t={t} />)}</div>;
  } else if (layout === "speaker") {
    body = <div className="flex h-full flex-col gap-2.5"><div className="min-h-0 flex-[4]">{main && <Tile t={main} big />}</div>{others.length > 0 && <div className="flex min-h-0 flex-1 justify-center gap-2.5">{others.slice(0, 5).map((t) => <div key={key(t)} className="aspect-video h-full"><Tile t={t} small /></div>)}</div>}</div>;
  } else if (layout === "screen") {
    body = screen
      ? <div className="flex h-full gap-2.5"><div className="min-w-0 flex-[4]"><Tile t={screen} big /></div><div className="flex min-w-0 flex-1 flex-col gap-2.5">{cams.slice(0, 4).map((t) => <div key={key(t)} className="aspect-video w-full"><Tile t={t} small /></div>)}</div></div>
      : <div className="flex h-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-white/25 text-center text-white/85"><MonitorUp className="h-8 w-8" /><p className="text-[15px] font-semibold">No one is sharing a screen yet</p><p className="text-[13px] text-white/60">Press Share at the bottom to show yours.</p></div>;
  } else {
    const big = screen ?? main;
    const small = screen ? main : others[0];
    body = <div className="relative h-full">{big && <Tile t={big} big />}{small && <div className="absolute bottom-3 right-3 aspect-video w-[26%] shadow-[0_6px_18px_rgba(0,0,0,0.35)]"><Tile t={small} small /></div>}</div>;
  }

  const background = look ? bgCss(scene?.look?.background ?? look.background) : BACKGROUNDS.blue;
  const logoOn = look ? (scene?.look && "logo" in scene.look ? scene.look.logo : look.logo) : null;
  const logo = look ? logoOn?.asset.url : fallbackLogo;
  const corner = logoOn?.corner ?? "tr";
  const banner = look?.banners.find((b) => b.id === kit.live.showing?.bannerId);
  const playing = kit.live.playing;
  const clip = playing && (playing.slot === "intro" || playing.slot === "outro") ? look?.[playing.slot] : null;
  const card = playing && !clip && playing.slot !== "intro" && playing.slot !== "outro" ? playing : null;
  const empty = !cams.length && !screens.length;
  if (empty) body = null;

  return (
    <div className="relative shrink-0 overflow-hidden rounded-2xl shadow-[0_12px_32px_rgba(16,24,40,0.22)]" style={{ width: STAGE_W, aspectRatio: "16 / 9", background }} data-fit="stage" data-testid="my-studio-stage">
      <div className={`absolute inset-x-[4.5%] top-[12.5%] transition-[bottom] duration-300 ${banner ? "bottom-[17%]" : "bottom-[8%]"}`}>{body}</div>
      {logo && <img src={logo} alt="Your show's logo" className={`absolute h-[11%] max-h-[50px] w-auto rounded-md object-contain ${corner.startsWith("b") ? (banner ? "bottom-[17%]" : "bottom-4") : "top-2"} ${corner.endsWith("l") ? "left-4" : "right-4"}`} />}
      {banner && <div className="absolute bottom-[3%] left-[4.5%] max-w-[80%] truncate rounded-lg bg-[#053877] px-4 py-2 text-[15px] font-bold text-white shadow-[0_6px_18px_rgba(0,0,0,0.3)]" data-testid="stage-banner">{banner.text}</div>}
      {/* Nobody on stage: the same screen the recording and the show have (Andrew, 23 Dec). */}
      {empty && <AwayScreen away={{ art: logo ? { kind: "logo", url: logo, plate: "none" } : { kind: "mark", url: "", plate: "none" }, name: title, message: "", image: "" }} />}
      {card && <LiveCard p={card} />}
      {clip && <video key={clip.id} src={clip.url} autoPlay muted playsInline onEnded={() => kit.play(null)} onError={() => kit.play(null)} className="absolute inset-0 h-full w-full bg-black object-contain" data-testid="stage-clip" />}
    </div>
  );
}

/** Our ready-made cards as guests see them (the host sees Engineering's RoomStage). The countdown ends on "We're starting". */
function LiveCard({ p }: { p: Playing }) {
  const now = useNow();
  const left = p.slot === "countdown" ? Math.max(0, Math.round(((p.minutes ?? 5) * 60_000 - (now - p.at)) / 1000)) : 0;
  const text = p.slot === "brb" ? "Be right back" : p.slot === "soon" ? "Starting soon" : p.slot === "thanks" ? "Thank you for watching" : left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "We're starting";
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[rgba(5,18,48,0.88)] text-center text-white" data-testid="stage-card">
      {p.slot === "countdown" && left > 0 && <p className="text-[15px] font-semibold uppercase tracking-[0.12em] text-white/70">Starting in</p>}
      <p className={`font-bold tracking-tight ${p.slot === "countdown" && left ? "text-6xl tabular-nums" : "text-4xl"}`}>{text}</p>
    </div>
  );
}

/** The speaker's level, as four green bars in the tile's corner (mockup v8). */
function Meter({ p }: { p: Participant }) {
  const [lvl, setLvl] = useState(0);
  useEffect(() => { const t = window.setInterval(() => setLvl(p.audioLevel ?? 0), 100); return () => window.clearInterval(t); }, [p]);
  const v = Math.min(1, lvl * 3);
  return (
    <div className="absolute bottom-3 right-3 flex h-[18px] items-end gap-[3px]" aria-hidden>
      {[0.45, 0.8, 0.6, 1].map((k, i) => <span key={i} className="w-1 rounded-sm bg-[#12b76a] transition-[height] duration-100" style={{ height: `${Math.max(4, Math.round(18 * Math.min(1, v * k + 0.2)))}px` }} />)}
    </div>
  );
}

const key = (t: TrackReferenceOrPlaceholder) => `${t.participant.identity}:${t.source}`;
const roleOf = (p: Participant) => p.attributes?.displayTitle || p.attributes?.title || (p.attributes?.role === "host" ? "Host" : "Guest");
const isCohost = (p: Participant, role: StudioRole) => p.attributes?.cohost === "1" || role.ids.has(p.identity);
/** The People row's second line: "Co-host", with their title after it when they gave one. */
const coLine = (p: Participant, role: StudioRole) => { const r = roleOf(p); return isCohost(p, role) ? (r === "Guest" ? "Co-host" : `Co-host · ${r}`) : r; };

function Tile({ t, big, small }: { t: TrackReferenceOrPlaceholder; big?: boolean; small?: boolean }) {
  const speaking = useIsSpeaking(t.participant);
  const nameOff = useParticipantAttribute("showName", { participant: t.participant }) === "0";
  const name = t.participant.name || t.participant.identity;
  const shows = isTrackReference(t) && !t.publication.isMuted && !!t.publication.track;
  const screen = t.source === Track.Source.ScreenShare;
  return (
    <div className={`relative flex h-full w-full items-center justify-center overflow-hidden rounded-xl bg-[#16264a] ${speaking && !screen ? "ring-[3px] ring-[rgba(18,183,106,0.9)]" : ""}`}>
      {shows && isTrackReference(t) ? <VideoTrack trackRef={t} className={`h-full w-full ${screen ? "object-contain" : "object-cover"} ${t.participant.isLocal && !screen ? "-scale-x-100" : ""}`} />
        : <div className={`flex items-center justify-center rounded-full bg-[#3a4f80] font-bold text-white ${small ? "h-10 w-10 text-sm" : big ? "h-28 w-28 text-4xl" : "h-24 w-24 text-3xl"}`}>{initials(name)}</div>}
      {!small && !(nameOff && !screen) && <div className="absolute bottom-3 left-3 max-w-[85%] truncate rounded-full bg-[rgba(5,18,48,0.78)] px-3 py-1.5 text-[13px] font-semibold text-white">{screen ? `${name}'s screen` : name}{!screen && <span className="font-medium text-[#9bb6e8]"> · {roleOf(t.participant)}</span>}</div>}
      {small && !nameOff && <div className="absolute bottom-1.5 left-2 max-w-[85%] truncate rounded-full bg-[rgba(5,18,48,0.78)] px-2 py-0.5 text-[11px] font-semibold text-white">{name}</div>}
      {speaking && !screen && !small && <Meter p={t.participant} />}
    </div>
  );
}

/** A whole card in the people row, with the row's p-1 either side: the host's w-56 card, a guest's w-44. */
const CARD_HOST = 232, CARD_GUEST = 184;
/** One host card beside Present or invite (sm:w-44) and the practice card (176px), with the two gap-2s. */
const STRIP_MIN = CARD_HOST + 176 + 176 + 16;
/** Two whole cards (the host and a guest, or the practice guest) beside Present or invite, so it doesn't wrap under them. */
const STRIP_ROW = CARD_HOST * 2 + 176 + 16;

/** Everyone in the room. The owner brings guests on stage or sends them backstage (phase 2). */
function PeopleStrip({ kit, owner, sharing, onShare, onInvite }: { kit: RoomKit; owner: boolean; sharing: boolean; onShare: () => void; onInvite: () => void }) {
  const isHost = useIsHost();
  const { cams } = useStageTracks();
  const scenes = !!kit.look;
  // The bigger tiles (21 Nov) mean only two fit beside the + on a laptop, so a third person sat
  // hidden in the scroll. Arrows show only when there is more to see that way.
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const left = el.scrollLeft > 2, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
  }, []);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);
  useEffect(measure, [cams.length, measure]);
  // Too narrow for a card, Present and the practice card side by side (a laptop with Scenes and the panel open,
  // under ~1280): the practice card moves into the Present or invite menu, as on a phone, instead of squeezing the row.
  const strip = useRef<HTMLDivElement>(null);
  const [tight, setTight] = useState(false);
  useEffect(() => {
    const el = strip.current;
    if (!el || !owner) return;
    const check = () => setTight(el.clientWidth < STRIP_MIN - 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [owner]);
  const nudge = (dir: 1 | -1) => {
    row.current?.scrollBy({ left: dir * (owner ? 236 : 188), behavior: "smooth" });
    window.setTimeout(measure, 450); // a smooth scroll doesn't always send its last scroll event
  };
  return (
    // The + sits outside the scrolling row: a scrolling row clips anything that pops out of it, so
    // its menu never showed (Andrew, 21 Nov: "This doesn't work").
    // Present or invite sits straight after the last person, not pushed to the far right (Andrew,
    // 21 Nov: "should be to the right next to the first card"): the row takes only the room its tiles
    // need and shrinks (then scrolls) when they don't fit. gap-2 plus the row's p-1 = the gap-3 between tiles.
    // Never narrower than one whole card (PM, 22 Dec: at 1280×800 with Scenes open the stage was 524px, the row got
    // 156px of it and a 224px card, its On stage button with it, could never be seen whole, even scrolled). The row
    // may run wider than a small stage, up to the column, to fit a card beside Present and the practice card
    // (STRIP_MIN); if even the column can't, the practice card goes into the Present or invite menu (tight, below), and
    // only past that does Present wrap under the row.
    <div ref={strip} className="mt-3 flex w-full shrink-0 flex-wrap gap-2" style={{ maxWidth: `max(${STAGE_W}, min(100%, ${STRIP_ROW}px))` }}>
    <div className="relative flex min-w-0" style={{ minWidth: `min(100%, ${owner ? CARD_HOST : CARD_GUEST}px)` }}>
    <div ref={row} onScroll={measure} className="flex min-w-0 snap-x gap-3 overflow-x-auto p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:snap-start" data-testid="my-studio-strip">
      {cams.map((t) => <PersonTile key={key(t)} t={t} kit={kit} owner={owner} scenes={scenes} />)}
      {owner && isHost && <PracticeTile scenes={scenes} />}
    </div>
      {more.left && <button type="button" onClick={() => nudge(-1)} aria-label="Show earlier people" className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-[#d0d5dd] bg-white text-[#344054] shadow-[0_1px_3px_rgba(16,24,40,0.18)] hover:bg-[#f9fafb]" data-testid="strip-scroll-left"><ChevronLeft className="h-4 w-4" /></button>}
      {more.right && <button type="button" onClick={() => nudge(1)} aria-label="Show more people" className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-[#d0d5dd] bg-white text-[#344054] shadow-[0_1px_3px_rgba(16,24,40,0.18)] hover:bg-[#f9fafb]" data-testid="strip-scroll-right"><ChevronRight className="h-4 w-4" /></button>}
    </div>
      <PresentButton kit={kit} owner={owner} sharing={sharing} canPresent={scenes && owner} onShare={onShare} onInvite={onInvite} practiceInMenu={tight} />
      {owner && isHost && !tight && <PracticeAdd />}
    </div>
  );
}

/**
 * Add a practice guest, always in view for the host (Andrew via PM, 19 Dec: "go with proposed"; it was only in the
 * Present or invite menu). It's a stand-in picture on the host's page only: no camera, no mic, never recorded or live.
 */
function PracticeAdd() {
  const pg = usePractice();
  const { data: me } = usePracticeMe();
  const shown = usePracticeShown();
  const { toast } = useToast();
  if (pg.on || !shown) return null;
  const hide = () => { practiceShown.set(false); toast({ title: "Practice guest hidden", description: "Bring it back any time in Settings." }); };
  return (
    // On a phone the row has no room for a second card; there it stays in the Present or invite menu.
    <div className="relative hidden shrink-0 py-1 sm:block">
      <button type="button" onClick={hide} aria-label="Hide the practice guest" title="Hide. Bring it back in Settings." className="absolute right-1.5 top-2.5 z-10 flex h-7 w-7 items-center justify-center rounded-full text-[#667085] hover:bg-[#f2f4f7] hover:text-[#344054]" data-testid="strip-practice-hide"><X className="h-4 w-4" /></button>
      <button type="button" onClick={() => (me?.on ? practiceCard.open(me) : practice.set(true))} className="flex h-[135px] w-32 flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-[#d0d5dd] bg-white px-3 text-center text-[13px] font-semibold text-[#344054] hover:border-[#98a2b3] hover:bg-[#f9fafb] sm:w-44" data-testid="strip-practice-add">
        <UserRound className="h-6 w-6 text-[#475467]" />
        <span className="text-balance">Add a practice guest</span>
        <span className="text-balance text-[12px] font-normal leading-snug text-[#667085]">{me?.on ? "Rehearse an interview. Only you hear it." : "Try your scenes. Only you see it."}</span>
      </button>
    </div>
  );
}

/**
 * The practice guest's card in the row, like a person's (Andrew, 19 Dec: "When you remove someone from stage, they should
 * remain in the back stage"): On stage or Backstage, the same buttons and gold edge as a guest. Backstage keeps it in the
 * row, off the stage and the scene pictures, and pauses the talking guest. Remove, the smaller button, takes it away.
 */
function PracticeTile({ scenes }: { scenes: boolean }) {
  const pg = usePractice();
  const talk = useTalkingGuest();
  const away = useStageAway();
  const hushed = usePracticeHushed() && !!talk;
  if (!pg.on) return null;
  const on = !pg.back;
  // Alone while recording or live, the stage shows "We'll be right back", so the card doesn't say On stage (PM, 23 Dec).
  const shown = on && !away;
  const name = talk ? `${talk.name} · AI practice guest` : PRACTICE_NAME;
  const tileBtn = "flex h-9 items-center justify-center gap-1.5 rounded-lg text-[13px] font-bold";
  const remove = () => { void endPracticeTalk(); practice.set(false); };
  return (
    <div className={`relative w-56 shrink-0 overflow-hidden rounded-xl border-2 bg-white ${scenes && shown ? "border-[#F0A71F]" : "border-[#e4e7ec]"} ${talk?.speaking && on && !hushed ? "ring-2 ring-[#12b76a] ring-offset-1" : ""}`} data-testid="strip-practice" data-on-stage={on ? "yes" : "no"}>
      <div className={`relative aspect-video w-full bg-[#e4e7ec] ${on ? "" : "opacity-60"}`}>
        <img src={talk?.face ?? pg.face} alt="" className="h-full w-full object-cover" />
        {/* On the picture, so the name below shows in full (it read "Practic…" beside this label). */}
        <span className="absolute bottom-2 left-2 rounded-[3px] bg-[#101828]/90 px-1.5 py-0.5 text-[11px] font-semibold text-white">Not recorded</span>
      </div>
      {hushed && <span className="absolute left-2.5 top-2.5 flex h-7 items-center gap-1 rounded-md bg-[#d92d20] px-2 text-xs font-bold text-white" data-testid="practice-muted"><MicOff className="h-3.5 w-3.5" />Muted</span>}
      {/* With Mute in the row there's no room for the word, so Remove is the X where a guest's card has its ⋯. */}
      {talk && scenes && <button type="button" onClick={remove} aria-label="Remove the practice guest" title="Remove" className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-white text-[#344054] shadow-[0_1px_3px_rgba(16,24,40,0.25)] hover:bg-[#f2f4f7]" data-testid="practice-remove"><X className="h-4 w-4" /></button>}
      <div className="flex h-8 items-center gap-1.5 px-2 text-left text-xs font-semibold">
        {talk ? <Volume2 className={`h-3.5 w-3.5 shrink-0 ${talk.speaking && on && !hushed ? "text-[#079455]" : "text-[#667085]"}`} /> : <UserRound className="h-3.5 w-3.5 shrink-0 text-[#667085]" />}
        <span className="min-w-0 flex-1 truncate" title={name}>{name}</span>
        {scenes && (shown ? <span className="shrink-0 text-[11px] font-bold text-[#B9770E]">On stage</span> : on ? <span className="shrink-0 text-[11px] font-semibold text-[#667085]" data-testid="practice-only">Practice only</span> : <span className="shrink-0 text-[11px] font-semibold text-[#667085]" data-testid="practice-backstage">Backstage</span>)}
      </div>
      <div className="flex gap-1.5 px-2 pb-2" data-testid="practice-controls">
        {/* The AI practice guest has a voice, so it has a guest's Mute, and Unmute (only you hear it). The silent one has nothing to mute. */}
        {talk && (
          <button type="button" onClick={() => hushPractice(!hushed)} className={`${tileBtn} min-w-0 flex-1 border border-[#d0d5dd] text-[#344054] hover:bg-[#f9fafb]`} aria-label={hushed ? "Unmute the practice guest" : "Mute the practice guest"} data-testid="practice-mute">
            {hushed ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}{hushed ? "Unmute" : "Mute"}
          </button>
        )}
        {scenes && (on ? (
          <button type="button" onClick={() => practice.setBack(true)} className={`${tileBtn} min-w-0 flex-1 border border-[#d0d5dd] text-[#344054] hover:bg-[#f9fafb]`} aria-label="Send the practice guest backstage" data-testid="practice-stage-off">
            <ArrowDownToLine className="h-4 w-4" />Backstage
          </button>
        ) : (
          <button type="button" onClick={() => practice.setBack(false)} className={`${tileBtn} min-w-0 flex-1 bg-[#F0A71F] text-[#1d1300] hover:brightness-105`} aria-label="Bring the practice guest on stage" data-testid="practice-stage-on">
            <ArrowUpToLine className="h-4 w-4" />On stage
          </button>
        ))}
        {!(talk && scenes) && <button type="button" onClick={remove} className={`${tileBtn} ${scenes ? "shrink-0 px-2.5" : "flex-1"} border border-[#e4e7ec] text-[13px] font-semibold text-[#475467] hover:bg-[#f9fafb]`} aria-label="Remove the practice guest" data-testid="practice-remove"><X className="h-3.5 w-3.5" />Remove</button>}
      </div>
    </div>
  );
}

/**
 * One person in the row (StreamYard's person tile, 21 Nov): their picture, a mic light (red when
 * muted, a green ring while they talk), and for the owner on a guest, a ⋯ menu: on stage or
 * backstage, mute their mic, remove them from the studio.
 * The host's and a co-host's own tile has the same two buttons (Andrew, 23 Dec: "Mute/unmute, same style as guest
 * tiles"; "Backstage: host leaves the stage but stays in the room"; "No Remove on your own tile").
 */
function PersonTile({ t, kit, owner, scenes }: { t: TrackReferenceOrPlaceholder; kit: RoomKit; owner: boolean; scenes: boolean }) {
  const { toast } = useToast();
  const p = t.participant;
  const name = p.name || p.identity;
  const on = kit.isOnStage(p.identity, p.attributes?.stage);
  const guest = p.identity.startsWith("guest-");
  const cam = isExtraCam(p.identity);
  const mine = owner && p.isLocal && !cam;
  const micPub = p.getTrackPublication(Track.Source.Microphone);
  const muted = useIsMuted(micPub ? { participant: p, source: Track.Source.Microphone, publication: micPub } : { participant: p, source: Track.Source.Microphone });
  const speaking = useIsSpeaking(p);
  const [menu, setMenu] = useState<null | { x: number; y: number; confirm?: boolean }>(null);
  const [busy, setBusy] = useState(false);
  const first = name.split(/\s+/)[0] || "them";
  // Co-host (22 Dec): the host makes a guest co-host from this ⋯ menu; everyone sees "Co-host" under their name.
  const role = useStudioRole();
  const coAttr = useParticipantAttribute("cohost", { participant: p });
  const co = coAttr === "1" || role.ids.has(p.identity);
  const act = async (url: string, fail: string) => {
    setBusy(true);
    try { await apiRequest("POST", url, { identity: p.identity }); setMenu(null); }
    catch (e) { toast({ title: fail, description: say(e), variant: "destructive" }); }
    finally { setBusy(false); }
  };
  const open = (e: React.MouseEvent<HTMLButtonElement>) => {
    // Fixed to the screen: the row scrolls sideways, and a scrolling row clips anything that pops out of it.
    const r = e.currentTarget.getBoundingClientRect();
    setMenu(menu ? null : { x: Math.max(8, Math.min(window.innerWidth - 248, r.right - 240)), y: r.top - 8 });
  };
  // It's pinned to where the ⋯ was, so a resize (a phone turning) or Escape closes it.
  const isOpen = !!menu;
  useEffect(() => {
    if (!isOpen) return;
    const close = () => setMenu(null);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("resize", close);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("resize", close); window.removeEventListener("keydown", key); };
  }, [isOpen]);
  const tileBtn = "flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg text-[13px] font-bold disabled:cursor-default";
  const item = "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[14px] font-medium text-[#101828] hover:bg-[#f2f4f7] disabled:cursor-default disabled:text-[#98a2b3] disabled:hover:bg-transparent";
  return (
    // StreamYard's tile (Andrew, 21 Nov: "should look like 2nd image"): the picture on top, mic and ⋯
    // in one pill over it, the name underneath. On stage shows as a gold edge, talking as a green ring.
    <div className={`relative ${owner ? "w-56" : "w-44"} shrink-0 overflow-hidden rounded-xl border-2 bg-white ${scenes && on ? "border-[#F0A71F]" : "border-[#e4e7ec]"} ${speaking && !muted ? "ring-2 ring-[#12b76a] ring-offset-1" : ""} ${on || owner ? "" : "opacity-70"}`} data-testid="strip-person" data-on-stage={on ? "yes" : "no"}>
      {/* Backstage dims the picture; for the host only the picture, so the On stage button stays full strength. */}
      <div className={`relative aspect-video w-full bg-[#e4e7ec] ${!on && owner ? "opacity-60" : ""}`}><MiniFace t={t} />
        {/* On the picture, so the name below shows in full (it read "Co-… (you)" beside the two labels). */}
        {co && <span className="absolute bottom-2 left-2 rounded-[3px] bg-[#053877] px-1.5 py-0.5 text-[11px] font-semibold text-white" data-testid="strip-cohost">Co-host</span>}
      </div>
      {owner && (guest || mine) && muted && <span className="absolute left-2.5 top-2.5 flex h-7 items-center gap-1 rounded-md bg-[#d92d20] px-2 text-xs font-bold text-white" data-testid="strip-muted"><MicOff className="h-3.5 w-3.5" />Muted</span>}
      <div className="absolute right-2.5 top-2.5 flex h-7 items-center gap-0.5 rounded-full bg-white px-1 shadow-[0_1px_3px_rgba(16,24,40,0.25)]">
        {cam ? <span className="flex h-6 w-6 items-center justify-center text-[#475467]" aria-label="Extra camera"><Video className="h-4 w-4" /></span>
          : <span className={`flex h-6 w-6 items-center justify-center rounded-full ${muted ? "text-[#d92d20]" : speaking ? "text-[#067647]" : "text-[#475467]"}`} data-testid="strip-mic" aria-label={muted ? "Mic off" : "Mic on"}>{muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}</span>}
        {owner && (guest || cam) && !p.isLocal && (
          <button type="button" onClick={open} aria-label={`More for ${name}`} aria-expanded={!!menu} className="flex h-6 w-6 items-center justify-center rounded-full text-[#344054] hover:bg-[#f2f4f7]" data-testid="strip-more"><MoreHorizontal className="h-4 w-4" /></button>
        )}
      </div>
      <div className="flex h-8 items-center gap-1.5 px-2 text-left text-xs font-semibold">
        {cam ? <Video className="h-3.5 w-3.5 shrink-0 text-[#667085]" /> : <UserRound className="h-3.5 w-3.5 shrink-0 text-[#667085]" />}
        <span className="flex min-w-0 flex-1" title={name}><span className="truncate">{name}</span>{p.isLocal && <span className="shrink-0 whitespace-pre" data-testid="strip-you"> (you)</span>}</span>
        {scenes && (on ? (owner && (guest || cam || mine) ? <span className="shrink-0 text-[11px] font-bold text-[#B9770E]" data-testid="strip-onstage">On stage</span> : null)
          : <span className="shrink-0 text-[11px] font-semibold text-[#667085]" data-testid="strip-backstage">Backstage</span>)}
      </div>
      {/* The two jobs as buttons you can see (Riccoh: "big, clear buttons to mute guests and bring them in and out";
          Andrew 19 Dec: "go with proposed"): Mute, and Backstage or On stage. ⋯ keeps Remove. A host can't unmute anyone. */}
      {owner && (guest || cam || mine) && (!cam || scenes) && (
        <div className="flex gap-1.5 px-2 pb-2" data-testid="strip-controls">
          {!cam && !p.isLocal && (
            <button type="button" disabled={muted || busy} onClick={() => void act("/api/host/my-studio/mute", `Couldn't mute ${first}`)} className={`${tileBtn} border ${muted ? "border-[#e4e7ec] text-[#98a2b3]" : "border-[#d0d5dd] text-[#344054] hover:bg-[#f9fafb]"}`} aria-label={muted ? `${name}'s mic is off` : `Mute ${name}`} data-testid="strip-mute">
              <MicOff className="h-4 w-4" />{muted ? "Mic off" : "Mute"}
            </button>
          )}
          {/* Your own mic: the same switch as Mic in the bar below, so the two always agree. */}
          {mine && (
            <button type="button" onClick={() => void (p as LocalParticipant).setMicrophoneEnabled(muted).catch((e) => toast({ title: muted ? "Couldn't unmute you" : "Couldn't mute you", description: say(e), variant: "destructive" }))} className={`${tileBtn} border border-[#d0d5dd] text-[#344054] hover:bg-[#f9fafb]`} aria-label={muted ? "Unmute yourself" : "Mute yourself"} data-testid="strip-mute-me">
              {muted ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}{muted ? "Unmute" : "Mute"}
            </button>
          )}
          {/* kit.backstage(identity, on): true brings them on stage, false sends them backstage. */}
          {scenes && (on ? (
            <button type="button" disabled={mine && kit.leaving} onClick={() => void kit.backstage(p.identity, false, mine)} className={`${tileBtn} border border-[#d0d5dd] text-[#344054] hover:bg-[#f9fafb] disabled:cursor-default`} aria-label={mine ? "Go backstage" : `Send ${name} backstage`} data-testid="strip-stage-off">
              {mine && kit.leaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowDownToLine className="h-4 w-4" />}Backstage
            </button>
          ) : (
            <button type="button" onClick={() => void kit.backstage(p.identity, true, mine)} className={`${tileBtn} bg-[#F0A71F] text-[#1d1300] hover:brightness-105`} aria-label={mine ? "Go back on stage" : `Bring ${name} on stage`} data-testid="strip-stage-on">
              <ArrowUpToLine className="h-4 w-4" />On stage
            </button>
          ))}
        </div>
      )}
      {menu && (
        <>
          <button type="button" aria-label="Close" className="fixed inset-0 z-30 cursor-default" onClick={() => setMenu(null)} />
          <div className="fixed z-40 w-60 -translate-y-full rounded-xl border border-[#e4e7ec] bg-white p-1.5 shadow-[0_12px_32px_rgba(16,24,40,0.18)]" style={{ left: menu.x, top: menu.y }} data-testid="strip-person-menu">
            {menu.confirm ? (
              <div className="p-2.5">
                <p className="text-sm font-semibold">Remove {name} from the studio?</p>
                <p className="mt-1 text-[13px] text-[#667085]">They leave the studio and the show. They can come back on your invite link.</p>
                <div className="mt-3 flex gap-2">
                  <button type="button" disabled={busy} onClick={() => void act("/api/host/my-studio/remove", `Couldn't remove ${first}`)} className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#d92d20] text-[13px] font-bold text-white disabled:opacity-60" data-testid="strip-remove-yes">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Remove</button>
                  <button type="button" onClick={() => setMenu(null)} className="h-9 flex-1 rounded-lg bg-white text-[13px] font-semibold text-[#344054] ring-1 ring-[#d0d5dd]">Cancel</button>
                </div>
              </div>
            ) : <>
              {cam ? <>
                <button type="button" onClick={() => { setMenu(null); void stopExtraCamera(p.identity); }} className={`${item} text-[#b42318]`} data-testid="strip-cam-off"><VideoOff className="h-[18px] w-[18px]" /> Turn off this camera</button>
              </> : <>
                {role.canMake && guest && (
                  <button type="button" disabled={busy} onClick={() => { setBusy(true); void role.set(p.identity, name, !co).then(() => setMenu(null)).finally(() => setBusy(false)); }} className={item} data-testid={co ? "strip-cohost-off" : "strip-cohost-on"}>
                    {co ? <UserMinus className="h-[18px] w-[18px]" /> : <UserCheck className="h-[18px] w-[18px]" />} {co ? "Remove co-host" : "Make co-host"}
                  </button>
                )}
                <button type="button" onClick={() => setMenu({ ...menu, confirm: true })} className={`${item} text-[#b42318]`} data-testid="strip-remove"><LogOut className="h-[18px] w-[18px]" /> Remove from studio</button>
              </>}
            </>}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The video on stage, heard in the studio (clipSound.ts): the intro or outro while it plays, or a
 * media scene's video. A play-once clip goes back to the scene before it when it ends. That's the
 * clip's own end, never a clock on someone talking, so the live-switching rule holds.
 */
function StageClipSound({ kit }: { kit: RoomKit }) {
  const look = kit.look;
  const p = kit.live.playing;
  const scene = look ? sceneLive(look, kit.live) : undefined;
  const heard = (a?: Asset | null) => !!a?.url && !(a.mime ?? "").startsWith("image");
  let clip: StageClip | null = null;
  if (look && p && (p.slot === "intro" || p.slot === "outro")) {
    const a = look[p.slot];
    if (heard(a)) clip = { key: `${p.slot}:${a!.id}`, url: a!.url, loop: false, sec: a!.sec };
  } else if (!p && scene && heard(scene.media) && (scene.type === "media" || scene.boxes?.some((b) => b.kind === "media"))) {
    const loop = scene.loop === true;
    clip = { key: `${scene.id}:${scene.media!.id}:${loop}`, url: scene.media!.url, loop, sec: scene.media!.sec };
  }
  const sceneId = scene?.id;
  // The intro and outro end through the preview (kit.play(null)); a play-once scene goes back here.
  // Back to the scene before it when the STAGE's copy ends, not this sound: the stage (like the filmed page) starts
  // the clip at its first frame, up to a few seconds after Play, so going back on this sound would cut its end.
  const waiting = useRef<() => void>();
  useEffect(() => () => waiting.current?.(), [clip?.key]);
  const held = useRef(false);
  held.current = !!sceneId && kit.live.clip?.scene === sceneId && kit.live.clip.paused === true;
  useClipSound(clip, clip && !clip.loop && !p ? () => {
    waiting.current?.();
    waiting.current = whenStageCopyEnds(clip.url, () => held.current, () => {
      const now = kit.look ? sceneLive(kit.look, kit.live) : undefined;
      if (now?.id === sceneId && !kit.live.playing) kit.stopPresenting(sceneId);
    });
  } : undefined, !p && sceneId && kit.live.clip?.scene === sceneId ? kit.live.clip : null);
  return null;
}

/**
 * Calls `done` once the stage's own copy of the clip (`url`, in [data-stage-root]) has ended. While it plays, the
 * deadline follows what's left of it (plus 1.5 s); while the host has it paused (the player bar), it waits; a copy
 * the browser stalled (a hidden tab pauses muted video) lets go when its time is up; when the stage never draws it
 * (4 s), it's done at once. Returns a cancel.
 */
function whenStageCopyEnds(url: string, hostPaused: () => boolean, done: () => void): () => void {
  const start = Date.now();
  let deadline = 0;
  let over = false;
  const finish = () => { if (over) return; over = true; window.clearInterval(t); done(); };
  const t = window.setInterval(() => {
    const v = stageCopies(url)[0];
    if (!v) { if (Date.now() - start > 4000) finish(); return; }
    if (v.ended) { finish(); return; }
    if (hostPaused()) { deadline = 0; return; }
    // Not loaded yet: count the clip's whole length from now.
    const left = Number.isFinite(v.duration) && v.duration > 0 ? Math.max(0, v.duration - v.currentTime) : 30;
    if (!v.paused || !deadline) deadline = Date.now() + left * 1000 + 1500;
    if (Number.isFinite(v.duration) && v.duration > 0 && left <= 0.05) finish();
  }, 200);
  // A copy that stops updating (a frozen tab) still lets go once its time is up.
  const guard = window.setInterval(() => { if (deadline && Date.now() > deadline) { window.clearInterval(guard); finish(); } if (over) window.clearInterval(guard); }, 500);
  return () => { over = true; window.clearInterval(t); window.clearInterval(guard); };
}

const mmss = (t: number) => (Number.isFinite(t) && t > 0 ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}` : "0:00");

/**
 * The clip on air, for the host only (never filmed): Pause / Play, From the start, Stop, and where it is
 * (Andrew, 24 Nov: "I don't see a stop and play"). Everyone's copy follows. The space bar pauses too,
 * unless they're typing. Under it, what happens next: back to the scene before it, or it loops.
 */
function ClipBar({ kit }: { kit: RoomKit }) {
  const el = useStageClipElement();
  const scene = kit.look ? sceneLive(kit.look, kit.live) : undefined;
  const on = !!el && !kit.live.playing && isClipScene(scene);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on || !el) return;
    const t = window.setInterval(() => tick((x) => x + 1), 250);
    return () => window.clearInterval(t);
  }, [on, el]);
  const paused = !!scene && kit.live.clip?.scene === scene.id && kit.live.clip.paused === true;
  const toggle = () => { if (el) void kit.clipAct(paused ? "play" : "pause", el.currentTime); };
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  useEffect(() => {
    if (!on) return;
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.code !== "Space" || e.repeat || e.metaKey || e.ctrlKey || e.altKey || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName)))) return;
      e.preventDefault();
      toggleRef.current();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [on]);
  if (!on || !el || !scene) return null;
  const len = el.duration || scene.media?.sec || 0;
  const at = Math.min(el.currentTime, len || el.currentTime);
  const back = kit.backOf(scene.id);
  const btn = "flex h-8 w-8 items-center justify-center rounded-lg text-[#344054] hover:bg-[#f2f4f7]";
  return (
    <div className="mt-3 w-full max-w-[560px] shrink-0" data-testid="clip-bar">
      <div className="flex items-center gap-1.5 rounded-xl border border-[#e4e7ec] bg-white px-2 py-1.5 shadow-[0_2px_8px_rgba(16,24,40,0.06)]">
        <button type="button" onClick={toggle} className={btn} aria-label={paused ? "Play" : "Pause"} title={paused ? "Play (space)" : "Pause (space)"} data-testid="clip-toggle">{paused ? <Play className="h-4 w-4 fill-current" /> : <Pause className="h-4 w-4 fill-current" />}</button>
        <button type="button" onClick={() => void kit.clipAct("restart", 0)} className={btn} aria-label="From the start" title="From the start" data-testid="clip-restart"><RotateCcw className="h-4 w-4" /></button>
        <button type="button" onClick={() => kit.stopPresenting(scene.id)} className={btn} aria-label="Stop" title={back ? `Stop: back to ${back.name}` : "Stop"} data-testid="clip-stop"><Square className="h-3.5 w-3.5 fill-current" /></button>
        <div className="mx-1.5 h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[#eaecf0]"><div className="h-full rounded-full bg-[#053877]" style={{ width: `${len ? Math.min(100, (at / len) * 100) : 0}%` }} /></div>
        <span className="shrink-0 pr-1 text-[12px] font-semibold tabular-nums text-[#475467]" data-testid="clip-time">{mmss(at)} / {mmss(len)}</span>
      </div>
      <p className="mt-1 px-1 text-[11.5px] text-[#667085]" data-testid="clip-next">{scene.loop === true ? "It loops until you pick another scene." : back ? `Back to ${back.name} when it ends.` : "It plays once."}</p>
    </div>
  );
}

/**
 * Slides on air: ‹ Slide 3 of 12 › over the host's own preview (never in the program), and the ← →
 * keys (Page Up / Page Down too, which most clickers send) while nobody's typing. Each turn puts that
 * page on the Presenting scene.
 */
function SlidesBar({ kit }: { kit: RoomKit }) {
  const { deck } = useDeck(true);
  const look = kit.look;
  const onAir = look ? sceneLive(look, kit.live) : undefined;
  const pages = deck?.pages ?? [];
  const i = onAir && onAir.type === "media" && onAir.name === PRESENT_NAME && onAir.media ? pages.findIndex((p) => p.id === onAir.media?.id) : -1;
  const show = i >= 0;
  const turn = (j: number) => {
    if (!onAir || j < 0 || j >= pages.length || j === i) return;
    const page = pages[j];
    kit.change((l) => ({ ...l, scenes: l.scenes.map((x) => (x.id === onAir.id ? { ...x, media: page } : x)) }));
  };
  const turnRef = useRef(turn);
  turnRef.current = turn;
  useEffect(() => {
    if (!show) return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); turnRef.current(i + 1); }
      if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); turnRef.current(i - 1); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [show, i]);
  if (!show) return null;
  const btn = "flex h-9 w-9 items-center justify-center rounded-full text-white hover:bg-white/15 disabled:opacity-35";
  return (
    <div className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full bg-[rgba(4,12,32,0.82)] px-1.5 py-1 text-white shadow-lg" data-testid="slides-bar">
      <button type="button" onClick={() => turn(i - 1)} disabled={i === 0} className={btn} aria-label="Previous slide" data-testid="slides-prev"><ChevronLeft className="h-5 w-5" /></button>
      <span className="min-w-[96px] text-center text-[13px] font-semibold tabular-nums" data-testid="slides-count">Slide {i + 1} of {pages.length}</span>
      <button type="button" onClick={() => turn(i + 1)} disabled={i === pages.length - 1} className={btn} aria-label="Next slide" data-testid="slides-next"><ChevronRight className="h-5 w-5" /></button>
    </div>
  );
}

/**
 * "Present or invite" (Andrew, 21 Nov, from StreamYard's own): a video or picture of yours fills the
 * stage, your screen, or a guest's link. A file goes onto one Presenting scene that's put on air at
 * once; Stop presenting goes back to the scene before it.
 */
function PresentButton({ kit, owner, sharing, canPresent, onShare, onInvite, practiceInMenu = false }: { kit: RoomKit; owner: boolean; sharing: boolean; canPresent: boolean; onShare: () => void; onInvite: () => void; practiceInMenu?: boolean }) {
  const { toast } = useToast();
  const [menu, setMenu] = useState<"" | "menu" | "rights" | "cams">("");
  const [busy, setBusy] = useState<string | null>(null);
  const [free, setFree] = useState<MediaDeviceInfo[] | null>(null);
  const video = useRef<HTMLInputElement | null>(null);
  const image = useRef<HTMLInputElement | null>(null);
  const pdf = useRef<HTMLInputElement | null>(null);
  // Off by default (Andrew, 24 Nov): a video plays once, then the stage goes back to the scene before it.
  const [loop, setLoop] = useState(false);
  const { localParticipant } = useLocalParticipant();
  const { deck, save: saveDeck } = useDeck(owner);
  const extra = useExtraCams();
  const look = kit.look;
  const onAir = look ? sceneLive(look, kit.live) : undefined;
  const presenting = isPresenting(onAir) && !!onAir!.media;

  const roomForScene = () => {
    if (!look) return false;
    const reuse = look.scenes.find((x) => isPresenting(x));
    if (!reuse && look.scenes.length >= LIMITS.scenes) { toast({ title: `You have ${LIMITS.scenes} scenes`, description: "Delete one, then present your file.", variant: "destructive" }); return false; }
    return true;
  };

  const present = async (f: File | undefined, kind: "video" | "photo") => {
    if (!f || !roomForScene()) return;
    setBusy("Uploading 0%");
    try {
      if (kind === "video") void warmClipSound().catch(() => {}); // the room's sound connection, ready before the clip starts
      kit.present(await kit.addAsset(kind, f, (p) => setBusy(`Uploading ${p}%`), kind === "video" ? true : undefined), kind === "video" && loop);
    } catch (e) { toast({ title: kind === "video" ? "Couldn't present that video" : "Couldn't present that picture", description: say(e), variant: "destructive" }); }
    finally { setBusy(null); if (video.current) video.current.value = ""; if (image.current) image.current.value = ""; }
  };

  /** A PDF: each page a picture, the deck kept for the arrows, page 1 on air. The last deck's pages are then deleted. */
  const presentSlides = async (f: File | undefined) => {
    if (!f || !roomForScene()) return;
    const old = deck?.pages ?? [];
    setBusy("Reading slides");
    try {
      const pictures = await pdfToPictures(f, (i, n) => setBusy(`Preparing ${i} of ${n}`));
      const pages: Asset[] = [];
      for (let i = 0; i < pictures.length; i++) pages.push(await kit.addAsset("photo", pictures[i], () => setBusy(`Uploading ${i + 1} of ${pictures.length}`)));
      await saveDeck(f.name.replace(/\.pdf$/i, ""), pages);
      kit.present(pages[0]);
      for (const a of old) void apiRequest("DELETE", `/api/host/room/assets/${encodeURIComponent(a.id)}`).catch(() => {});
    } catch (e) { toast({ title: "Couldn't present those slides", description: say(e), variant: "destructive" }); }
    finally { setBusy(null); if (pdf.current) pdf.current.value = ""; }
  };

  const openCams = async () => {
    setMenu("cams"); setFree(null);
    const using = (localParticipant.getTrackPublication(Track.Source.Camera)?.track?.mediaStreamTrack.getSettings().deviceId) ?? "";
    try { setFree(await freeCameras(using ? [using] : [])); } catch { setFree([]); }
  };
  const addCam = async (d: MediaDeviceInfo) => {
    setMenu(""); setBusy("Adding camera");
    try { await addExtraCamera(d, localParticipant.name || "You"); }
    catch (e) { toast({ title: "Couldn't add that camera", description: say(e), variant: "destructive" }); }
    finally { setBusy(null); }
  };
  const stop = () => kit.stopPresenting();

  const practiceOn = usePractice().on;
  const isHost = useIsHost();
  const { data: practiceMe } = usePracticeMe(owner && isHost);
  const practiceShownNow = usePracticeShown();
  const item = "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[15px] font-medium text-[#101828] hover:bg-[#f2f4f7]";
  const pick = (fn: () => void) => () => { setMenu(""); fn(); };
  return (
    <div className="relative shrink-0 py-1">
      <button type="button" onClick={() => setMenu(menu ? "" : "menu")} disabled={busy !== null} aria-expanded={!!menu} className={`flex h-[135px] w-32 flex-col sm:w-44 items-center justify-center gap-2.5 rounded-xl border-2 bg-white text-[13px] font-semibold text-[#344054] hover:bg-[#f9fafb] disabled:opacity-80 ${menu ? "border-[#84adff] ring-2 ring-[#d1e0ff]" : "border-[#e4e7ec]"}`} data-testid="strip-add">
        {busy !== null ? <><Loader2 className="h-5 w-5 animate-spin" /> {busy}</> : <>
          <span className="flex items-center gap-3 rounded-full border border-[#d0d5dd] bg-white px-4 py-2 shadow-[0_1px_2px_rgba(16,24,40,0.06)]"><MonitorUp className="h-5 w-5" />{owner && <UserPlus className="h-5 w-5" />}</span>
          {owner ? "Present or invite" : "Share your screen"}
        </>}
      </button>
      <input ref={video} type="file" accept="video/mp4,video/quicktime,video/webm" className="hidden" onChange={(e) => void present(e.target.files?.[0], "video")} />
      <input ref={image} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => void present(e.target.files?.[0], "photo")} />
      <input ref={pdf} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => void presentSlides(e.target.files?.[0])} data-testid="present-pdf-input" />
      {menu && (
        <>
          <button type="button" aria-label="Close" className="fixed inset-0 z-10 cursor-default" onClick={() => setMenu("")} />
          <div className="absolute bottom-[calc(100%+8px)] right-0 z-20 w-64 rounded-xl border border-[#e4e7ec] bg-white p-1.5 shadow-[0_12px_32px_rgba(16,24,40,0.18)]" data-testid="strip-add-menu">
            {menu === "cams" ? (
              <div className="p-1">
                <p className="px-2 pb-1 pt-1.5 text-sm font-semibold">Add another camera</p>
                <p className="px-2 pb-2 text-[13px] text-[#667085]">A second camera on this computer joins as its own picture. Put it on stage like a guest.</p>
                {free === null ? <p className="flex items-center gap-2 px-2 py-2 text-[13px] text-[#667085]"><Loader2 className="h-4 w-4 animate-spin" /> Looking for cameras…</p>
                  : free.length === 0 ? <p className="rounded-lg bg-[#f9fafb] px-2.5 py-2 text-[13px] text-[#475467]" data-testid="cams-none">We found no other camera on this computer. Plug one in (a USB webcam or a camera with a USB cable), then try again.</p>
                  : free.map((d) => <button key={d.deviceId} type="button" onClick={() => void addCam(d)} className={item} data-testid="cams-pick"><Video className="h-[18px] w-[18px]" /> <span className="truncate">{d.label || "Camera"}</span></button>)}
              </div>
            ) : menu === "rights" ? (
              <div className="p-2.5">
                <p className="text-sm font-semibold">Present a video</p>
                <p className="mt-1 text-[13px] text-[#667085]">It fills the stage and plays once, with its sound, for everyone in your studio and in the recording and live show. Then the stage goes back to the scene before it.</p>
                <label className="mt-3 flex items-start gap-2 text-[13px] font-medium"><input type="checkbox" className="mt-0.5" checked={loop} onChange={(e) => setLoop(e.target.checked)} data-testid="present-loop" /> Loop it until I stop presenting</label>
                <label className="mt-2 flex items-start gap-2 text-[13px] font-medium"><input type="checkbox" className="mt-0.5" onChange={(e) => { if (e.target.checked) { setMenu(""); video.current?.click(); } }} data-testid="present-rights" /> I have the rights to use this video</label>
              </div>
            ) : <>
              {canPresent && presenting && <><button type="button" onClick={pick(stop)} className={item} data-testid="present-stop"><Square className="h-[18px] w-[18px] fill-current text-[#b42318]" /> Stop presenting</button><div className="my-1 h-px bg-[#eaecf0]" /></>}
              {canPresent && <>
                <button type="button" onClick={() => setMenu("rights")} className={item} data-testid="present-video"><Clapperboard className="h-[18px] w-[18px]" /> Video file</button>
                <button type="button" onClick={pick(() => image.current?.click())} className={item} data-testid="present-image"><ImageIcon className="h-[18px] w-[18px]" /> Image file</button>
                <button type="button" onClick={pick(() => pdf.current?.click())} className={item} data-testid="present-slides"><Presentation className="h-[18px] w-[18px]" /> <span>Slides <span className="text-[13px] text-[#667085]">(PDF)</span></span></button>
                <div className="my-1 h-px bg-[#eaecf0]" />
              </>}
              <button type="button" onClick={pick(onShare)} className={item} data-testid="strip-add-screen"><MonitorUp className="h-[18px] w-[18px]" /> {sharing ? "Stop sharing screen" : "Share screen"}</button>
              {owner && extra.length < EXTRA_CAMS && <button type="button" onClick={() => void openCams()} className={item} data-testid="present-camera"><Video className="h-[18px] w-[18px]" /> Extra camera</button>}
              {owner && <><div className="my-1 h-px bg-[#eaecf0]" /><button type="button" onClick={pick(onInvite)} className={item} data-testid="strip-add-invite"><UserPlus className="h-[18px] w-[18px]" /> Invite guest</button></>}
              {owner && isHost && !practiceOn && practiceShownNow && <button type="button" onClick={pick(() => (practiceMe?.on ? practiceCard.open(practiceMe) : practice.set(true)))} className={`${item} ${practiceInMenu ? "" : "sm:hidden"}`} data-testid="present-practice"><UserRound className="h-[18px] w-[18px]" /> <span>Add a practice guest <span className="block text-[12px] font-normal text-[#667085]">Try your scenes. Only you see it.</span></span></button>}
            </>}
          </div>
        </>
      )}
    </div>
  );
}

/** Whether you're backstage. useLocalParticipant doesn't re-render on attribute changes; the attribute hook does, so it shows the moment you're moved. */
function useMeBackstage(kit: RoomKit): boolean {
  const { localParticipant } = useLocalParticipant();
  const stage = useParticipantAttribute("stage", { participant: localParticipant });
  return !kit.isOnStage(localParticipant.identity, stage);
}

/** The notice shows each time you go backstage, until you close it (Andrew, 23 Dec: "let the host x out"). Your card still says Backstage. */
function useBackstageNote(kit: RoomKit): { show: boolean; close: () => void } {
  const back = useMeBackstage(kit);
  // Kept in the kit: the note sits in one place on a wide screen and another on a phone, and closing it closes both.
  const { noteClosed: closed, setNoteClosed: setClosed } = kit;
  useEffect(() => { if (!back) setClosed(false); }, [back, setClosed]);
  return { show: back && !closed, close: () => setClosed(true) };
}

/**
 * Right under the stage: Mark a clip on the right and, while the host or a co-host is backstage, their notice beside it.
 * The row is there either way, so the stage keeps its size as they step off and back (PM, 23 Dec: it went from 577 to 474
 * wide and everything jumped). A phone has no room for both; its notice is lower down (Backstage).
 */
function ClipRow({ kit, recording }: { kit: RoomKit; recording: boolean }) {
  const note = useBackstageNote(kit);
  // Beside a small stage the row may run as wide as the people row, for the notice to fit on its one line.
  const w = note.show ? `max(${STAGE_ONLY_W}, min(100% - 16px - var(--talk-room, 0px), ${STRIP_ROW}px))` : STAGE_ONLY_W;
  return (
    <div className="mt-2 flex w-full shrink-0 justify-end gap-2" style={{ maxWidth: w, marginRight: "var(--talk-room, 0px)" }} data-testid="clip-row">
      {note.show && <BackstageNote onClose={note.close} className="hidden h-8 min-w-0 flex-1 rounded-[10px] pl-3 [container-type:inline-size] sm:flex" row />}
      <MarkClip recording={recording} onStage />
    </div>
  );
}

/** The host's or a co-host's own "You're backstage". The way back is On stage on their own card (Andrew, 23 Dec: no second one here). */
function BackstageNote({ onClose, className, row = false }: { onClose: () => void; className: string; row?: boolean }) {
  const role = useStudioRole();
  const more = role.cohost ? "You're not in the recording or the live show." : "Only people in the studio can hear you.";
  return (
    <div className={`items-center gap-2 bg-[#fff8e6] text-[#7a4e00] ${row ? "text-[13px]" : "text-sm"} ${className}`} title={row ? more : undefined} data-testid={row ? "you-backstage-row" : "you-backstage"}>
      {/* In the row, the second sentence only where the whole of it fits on the line. */}
      <p className={`min-w-0 flex-1 ${row ? "truncate" : "text-pretty"}`}><span className="font-bold">You're backstage.</span>{row ? <span className={`hidden ${role.cohost ? "[@container(min-width:440px)]:inline" : "[@container(min-width:410px)]:inline"}`}> {more}</span> : ` ${more}`}</p>
      <button type="button" onClick={onClose} aria-label="Close this note" title="Close" className={`flex shrink-0 items-center justify-center rounded-lg hover:bg-[#fdecc0] ${row ? "h-7 w-7" : "tap-44 h-9 w-9"}`} data-testid={row ? "you-backstage-close-row" : "you-backstage-close"}><X className="h-4 w-4" /></button>
    </div>
  );
}

/**
 * Whoever is backstage is told so: they're in the room, not in the recording or the show. The host's and a co-host's is
 * beside Mark a clip (ClipRow), or here on a phone, and they can close it.
 */
function Backstage({ kit, owner }: { kit: RoomKit; owner: boolean }) {
  const back = useMeBackstage(kit), note = useBackstageNote(kit);
  if (!back) return null;
  if (owner) return note.show ? <BackstageNote onClose={note.close} className={`mt-3 flex w-full shrink-0 rounded-xl py-2 pl-4 pr-2 ${MARK_CLIP ? "sm:hidden" : ""}`} /> : null;
  return <p style={{ maxWidth: STAGE_W }} className="mt-3 w-full shrink-0 rounded-xl bg-[#fff8e6] px-4 py-2.5 text-sm font-semibold text-[#7a4e00]" data-testid="you-backstage">You're backstage. You're not in the recording or the live show until the host brings you on.</p>;
}

function MiniFace({ t }: { t: TrackReferenceOrPlaceholder }) {
  const name = t.participant.name || t.participant.identity;
  const shows = isTrackReference(t) && !t.publication.isMuted && !!t.publication.track;
  return shows && isTrackReference(t)
    ? <VideoTrack trackRef={t} className={`absolute inset-0 h-full w-full object-cover ${t.participant.isLocal ? "-scale-x-100" : ""}`} />
    : <div className="absolute inset-0 flex items-center justify-center"><div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#98a2b3] text-sm font-bold text-white">{initials(name)}</div></div>;
}

/* ── Right panel ── */

function PanelHead({ title, line }: { title: string; line: string }) {
  return <div className="px-5 pt-5"><p className="text-lg font-bold tracking-tight">{title}</p><p className="mt-0.5 text-[13px] text-[#667085]">{line}</p></div>;
}

function PeoplePanel({ owner, studio, onCopy, kit, meKey, showArt }: { owner: boolean; studio?: Studio; onCopy: () => void; kit: RoomKit; meKey: string; showArt: boolean }) {
  const people = useParticipants().filter((p) => !isPlayer(p));
  const role = useStudioRole();
  const [busyId, setBusyId] = useState("");
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHead title="People" line={(() => { const back = people.filter((p) => p.attributes?.stage === "off").length; return back ? `${people.length} in the studio, ${back} backstage.` : `${people.length} in the studio. Everyone here is on the stage.`; })()} />
      <ul className="mt-4 min-h-0 flex-1 space-y-1 overflow-y-auto px-3">
        {people.map((p) => (
          <li key={p.identity} className={`flex flex-wrap items-center gap-3 rounded-xl px-2 py-2 ${p.isLocal ? "bg-[#f9fafb]" : "hover:bg-[#f9fafb]"}`} data-testid={p.isLocal ? "people-me" : undefined}>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#3a4f80] text-xs font-bold text-white">{initials(p.name || p.identity)}</div>
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{p.name || p.identity}{p.isLocal ? " (you)" : ""}</p><p className="truncate text-xs text-[#667085]" data-testid="people-role">{coLine(p, role)}</p>
              {role.canMake && !p.isLocal && p.identity.startsWith("guest-") && (() => {
                const co = isCohost(p, role);
                return (
                  <button type="button" disabled={busyId === p.identity} onClick={() => { setBusyId(p.identity); void role.set(p.identity, p.name || p.identity, !co).finally(() => setBusyId("")); }} className="mt-0.5 inline-flex items-center gap-1 text-xs font-bold text-[#053877] hover:underline disabled:opacity-60" data-testid={co ? "people-cohost-off" : "people-cohost-on"}>
                    {busyId === p.identity && <Loader2 className="h-3 w-3 animate-spin" />}{co ? "Remove co-host" : "Make co-host"}
                  </button>
                );
              })()}</div>
            {p.isMicrophoneEnabled ? <Mic className="h-4 w-4 text-[#475467]" aria-label="Mic on" /> : <MicOff className="h-4 w-4 text-[#b42318]" aria-label="Muted" />}
            {p.isCameraEnabled ? <Video className="h-4 w-4 text-[#475467]" aria-label="Camera on" /> : <VideoOff className="h-4 w-4 text-[#98a2b3]" aria-label="Camera off" />}
            {p.isLocal && <div className="basis-full"><MyStageRow meKey={meKey} /></div>}
          </li>
        ))}
      </ul>
      {owner && studio && (
        <div className="m-4 rounded-2xl border border-[#e4e7ec] bg-[#fcfcfd] p-4">
          <p className="text-sm font-bold">Invite a guest</p>
          <p className="mt-0.5 text-[13px] text-[#667085]">Send this link. They pick a name and they're in. No account needed.</p>
          <div className="mt-3 flex gap-2">
            <input readOnly value={studio.inviteLink} onFocus={(e) => e.currentTarget.select()} className="h-10 min-w-0 flex-1 truncate rounded-lg border border-[#d0d5dd] bg-white px-3 text-[13px] text-[#475467]" aria-label="Invite link" />
            <button type="button" onClick={onCopy} className="flex h-10 items-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold text-white" style={{ background: NAVY }}><Copy className="h-4 w-4" /> Copy</button>
          </div>
          {!role.cohost && <NewInviteLink />}
        </div>
      )}
    </div>
  );
}

/** A fresh guest link; the old one stops working at once. It lived on the Studios page's Invite button until that left the header (17 Dec). */
function NewInviteLink() {
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const renew = async () => {
    setBusy(true); setError("");
    try { qc.setQueryData(["/api/host/my-studio"], await (await apiRequest("PATCH", "/api/host/my-studio", { newInvite: true })).json()); setAsking(false); }
    catch (e) { setError(((e as Error).message ?? "").replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, "") || "Try again in a moment."); }
    finally { setBusy(false); }
  };
  return (
    <div className="mt-2.5 text-[12.5px] text-[#667085]">
      {asking ? (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>Make a new link? The old one stops working.</span>
          <button type="button" onClick={() => void renew()} disabled={busy} className="inline-flex items-center gap-1 font-bold text-[#053877] hover:underline disabled:opacity-50" data-testid="studio-new-link-yes">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Make a new link</button>
          <button type="button" onClick={() => setAsking(false)} className="font-semibold hover:text-[#101828]">Cancel</button>
        </span>
      ) : (
        <span><button type="button" onClick={() => setAsking(true)} className="font-semibold text-[#344054] hover:underline" data-testid="studio-new-link">New link</button> · the old one stops working</span>
      )}
      {error && <p className="mt-1.5 font-medium text-[#b42318]">{error}</p>}
    </div>
  );
}

/**
 * Your own row in People: the name on stage, and whether it shows (Andrew, 24 Nov). Saved at once,
 * remembered for this studio, and the stage, recording and live show change straight away. The show's
 * own logo is set in Media > Logo (Bottom left / Bottom right / None), the one place for it (PM, 25 Nov).
 */
function MyStageRow({ meKey }: { meKey: string }) {
  const { localParticipant } = useLocalParticipant();
  const { toast } = useToast();
  const shown = useParticipantAttribute("showName", { participant: localParticipant }) !== "0";
  const [name, setName] = useState(localParticipant.name ?? "");
  const saved = useRef(localParticipant.name ?? "");
  const saveName = async () => {
    const n = name.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!n) { setName(saved.current); return; }
    if (n === saved.current) return;
    try { await localParticipant.setName(n); saved.current = n; saveMe(meKey, { name: n }); }
    catch (e) { setName(saved.current); toast({ title: "Couldn't change your name", description: say(e), variant: "destructive" }); }
  };
  const setShown = (on: boolean) => {
    saveMe(meKey, { showName: on });
    void localParticipant.setAttributes({ showName: on ? "1" : "0" }).catch((e) => toast({ title: "Couldn't change that", description: say(e), variant: "destructive" }));
  };
  return (
    <div className="mt-1 space-y-2.5 pl-12 pb-1">
      <label className="block text-xs font-semibold text-[#475467]">
        Your name on screen
        <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onBlur={() => void saveName()} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { setName(saved.current); (e.target as HTMLInputElement).blur(); } }}
          className="mt-1 block h-9 w-full rounded-lg border border-[#d0d5dd] bg-white px-2.5 text-sm font-semibold text-[#101828]" data-testid="me-name" />
      </label>
      <Switch on={shown} onChange={setShown} label="Show my name" testId="me-show-name" />
    </div>
  );
}

function Switch({ on, onChange, label, testId }: { on: boolean; onChange: (on: boolean) => void; label: string; testId: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-center justify-between gap-3 text-left text-sm font-medium text-[#344054]" data-testid={testId}>
      {label}
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-[#053877]" : "bg-[#d0d5dd]"}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-[left] ${on ? "left-[18px]" : "left-0.5"}`} /></span>
    </button>
  );
}

function NotesPanel({ roomKey, text, setText, prompter, sync, ready, scriptKey, swapLine }: { swapLine: ReactNode; roomKey: string; text: string; setText: (t: string) => void; prompter: boolean; sync?: NotesSync; ready: boolean; scriptKey: string }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHead title={prompter ? "Teleprompter" : "Notes"} line={sync === undefined ? "Only you see these. They stay on this computer." : "Only you see this. Each studio keeps its own, and it's here on any computer."} />
      {sync !== undefined && sync !== "" && (
        <p className={`mx-4 mt-2 text-[12px] ${sync === "error" ? "text-[#b42318]" : "text-[#667085]"}`} data-testid="notes-sync">
          {sync === "saving" ? "Saving…" : sync === "saved" ? "Saved to your studio" : "Couldn't save just now. It's kept on this computer, and we'll try again when you type."}
        </p>
      )}
      {swapLine}
      {prompter && <PrompterSwitch roomKey={roomKey} text={text} />}
      {/* Saved scripts live on the studio, so only when Notes are saved there (the owner). */}
      {prompter && sync !== undefined && ready && <ScriptsBar key={scriptKey} roomKey={scriptKey} text={text} setText={setText} />}
      <textarea value={text} readOnly={!ready} onChange={(e) => setText(e.target.value)} placeholder={ready ? "Questions for your guest, talking points, the sponsor read…" : "Opening this studio's script…"} className="m-4 min-h-0 flex-1 resize-none rounded-xl border border-[#d0d5dd] p-3.5 text-[14px] leading-relaxed outline-none focus:border-[#053877] focus:ring-2 focus:ring-[#053877]/15" data-testid="studio-notes" />
    </div>
  );
}

function ChatPanel() {
  const { chatMessages, send, isSending } = useChat();
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [chatMessages.length]);
  const go = async () => { const t = text.trim(); if (!t) return; setText(""); await send(t).catch(() => setText(t)); };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHead title="Chat" line="Messages go to everyone in the studio. They aren't saved." />
      <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto px-5">
        {chatMessages.length === 0 && <p className="pt-6 text-center text-[13px] text-[#98a2b3]">No messages yet.</p>}
        {chatMessages.map((m) => (
          <div key={m.id ?? m.timestamp}>
            <p className="text-xs font-semibold text-[#667085]">{m.from?.isLocal ? "You" : m.from?.name || "Someone"}</p>
            <p className="mt-0.5 whitespace-pre-wrap break-words text-[14px]">{m.message}</p>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void go(); }} className="m-4 flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message" className="h-10 min-w-0 flex-1 rounded-lg border border-[#d0d5dd] px-3 text-sm outline-none focus:border-[#053877]" data-testid="chat-input" />
        <button type="submit" disabled={isSending || !text.trim()} className="h-10 rounded-lg px-4 text-sm font-semibold text-white disabled:opacity-50" style={{ background: NAVY }}>Send</button>
      </form>
    </div>
  );
}

/* ── Sheets ── */

function Sheet({ onClose, width = 640, children, testId }: { onClose: () => void; width?: number; children: ReactNode; testId: string }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(16,24,40,0.45)] p-4" onClick={onClose}>
      <div role="dialog" aria-modal className="relative max-h-[calc(100dvh-32px)] w-full overflow-y-auto rounded-[20px] bg-white p-6 text-[#101828] shadow-[0_24px_64px_rgba(16,24,40,0.3)]" style={{ maxWidth: width }} onClick={(e) => e.stopPropagation()} data-testid={testId}>
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full text-[#667085] hover:bg-[#f2f4f7]"><X className="h-5 w-5" /></button>
        {children}
      </div>
    </div>
  );
}

/** Exported for the help article's picture of it (/help/youtube). */
/** Go live's watch-page row on phones: "Copy link" as the line under the name, then "Copied". */
function PhoneCopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={() => void navigator.clipboard.writeText(url).then(() => { setDone(true); window.setTimeout(() => setDone(false), 2000); }).catch(() => {})} className="text-[13px] font-semibold text-[#053877] underline decoration-[#98a2b3] underline-offset-2 sm:hidden" data-testid="golive-page-copy-phone">
      {done ? "Copied" : "Copy link"}
    </button>
  );
}

export function GoLiveSheet({ studio, onClose, onAdd }: { studio: Studio; onClose: () => void; onAdd: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [title, setTitle] = useState(`${studio.name} · ${today()}`);
  const [busy, setBusy] = useState<"" | "patch" | "go">("");
  const [error, setError] = useState("");
  // Connect YouTube as the main way in (Andrew, 22 Nov: "Yes, build it"); open to everyone since Google approved the app (11 Dec).
  const canConnect = !!useYoutubeKey().data?.canConnect;
  const [pasting, setPasting] = useState(false);
  // LinkedIn Live (4 Dec): its own row under YouTube while the account can use it; the live start includes it when ready and on.
  const li = useLinkedin().data;
  const liOn = linkedinOn(li);
  // "Also record to my Library" (Andrew, 22 Nov: "They may not want to go live. They just may want to record it"):
  // on by default, untick to stream only. Already recording: it stays on and can't be unticked here.
  const [alsoRecord, setAlsoRecord] = useState(true);
  const recordToo = !!studio.recording || (alsoRecord && studio.canRecord);
  const set = (s: Studio) => qc.setQueryData(["/api/host/my-studio"], s);
  const patch = async (body: Record<string, unknown>) => {
    setBusy("patch"); setError("");
    try { set((await (await apiRequest("PATCH", "/api/host/my-studio", body)).json()) as Studio); return true; }
    catch (e) { setError(say(e)); return false; }
    finally { setBusy(""); }
  };
  const ytOn = studio.youtube && studio.youtubeOn;
  const pageOn = !!studio.livePage?.on;
  const anyOn = pageOn || ytOn || liOn || studio.streams.some((s) => s.on);
  /** Their MilitaryVoices live page on or off: the same switch as Integrations → Live. */
  const togglePage = async () => {
    setBusy("patch"); setError("");
    try {
      await apiRequest("PUT", "/api/host/live-page", { on: !pageOn });
      set((await (await apiRequest("GET", "/api/host/my-studio")).json()) as Studio);
      void qc.invalidateQueries({ queryKey: ["/api/host/live-page"] });
    } catch (e) { setError(say(e)); } finally { setBusy(""); }
  };
  const start = async () => {
    setBusy("go"); setError("");
    try {
      if (recordToo && !studio.recording) set((await (await apiRequest("POST", "/api/host/my-studio/record", { on: true })).json()) as Studio);
      set((await (await apiRequest("POST", "/api/host/my-studio/live", { on: true, title: title.trim() || studio.name })).json()) as Studio);
      toast(recordToo ? { title: "You're live", description: "It's recording to your Library too." } : { title: "You're live", description: "Not recording. Press Record at the top any time." });
      onClose();
    } catch (e) { setError(say(e)); setBusy(""); }
    void qc.invalidateQueries({ queryKey: STUDIO_HOURS_KEY });
  };
  const row = "flex items-center gap-4 rounded-2xl border p-4";
  const icon = "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl";
  return (
    <Sheet onClose={onClose} testId="go-live-sheet">
      <h2 className="text-[22px] font-bold tracking-tight">Go live</h2>
      <p className="mt-1 text-[15px] text-[#475467]">Pick where the show goes.</p>
      <div className="mt-5 space-y-2.5">
        {/* Their watch page (25 Nov: "Yes, build it", the watch page for everyone): every account has one, SmartLink or not.
            Copy link sits beside it so they can send it before the show. */}
        {studio.livePage?.url && (
          <div className={`flex items-center gap-3 rounded-2xl border p-4 sm:gap-4 ${pageOn ? "border-2 border-[#053877] bg-[#f5f8fd] p-[15px]" : "border-[#e4e7ec]"}`} data-testid="golive-page-row">
            <img src="/icons/mv-mark.png" alt="" aria-hidden className={`${icon} object-cover`} />
            {/* On phones the address would be cut to "militaryv…", so Copy link takes its line and the name stays whole (PM, 4 Dec). */}
            <div className="min-w-0 flex-1"><p className="whitespace-nowrap font-semibold"><span className="hidden sm:inline">Your watch page</span><span className="sm:hidden">Watch page</span></p><p className="hidden truncate text-[13px] text-[#475467] sm:block">{studio.livePage.url.replace(/^https?:\/\/(www\.)?/, "")}</p><PhoneCopyLink url={studio.livePage.url} /></div>
            <span className="hidden sm:block"><CopyLinkButton url={studio.livePage.url} testId="golive-page-copy" /></span>
            <button type="button" onClick={() => void togglePage()} disabled={busy !== ""} aria-pressed={pageOn} className={`h-9 shrink-0 rounded-xl px-3 text-sm font-bold disabled:opacity-60 sm:px-4 ${pageOn ? "text-white" : "border border-[#d0d5dd] bg-white text-[#344054]"}`} style={pageOn ? { background: NAVY } : undefined} data-testid="golive-page-toggle">{pageOn ? "Selected" : "Select"}</button>
          </div>
        )}
        {/* YouTube by their own stream key (Andrew, 22 Nov: "Yes, one connection"); the old Google sign-in still works until they save one. */}
        <div className={`rounded-2xl border p-4 ${ytOn ? "border-2 border-[#053877] bg-[#f5f8fd] p-[15px]" : "border-[#e4e7ec]"}`} data-testid="golive-youtube-row">
          <div className="flex items-center gap-4">
            <div className={`${icon} bg-white ring-1 ring-black/10`}><BrandMark brand="youtube" className="h-6 w-6" /></div>
            <div className="min-w-0 flex-1"><p className="font-semibold">YouTube</p><p className="truncate text-[13px] text-[#475467]">{studio.youtubeKey ? <><span className="sm:hidden">Stream key saved</span><span className="hidden sm:inline">Your stream key {studio.youtubeKey}</span></> : studio.youtube ? <><span className="sm:hidden">Connected</span><span className="hidden sm:inline">Your channel · connected</span></> : canConnect ? "Not connected yet" : "Paste your stream key once, then it's one press."}</p></div>
            {!studio.youtube && canConnect && !pasting && (
              <div className="flex shrink-0 flex-col items-end gap-1">
                <a href={youtubeConnectHref("studio")} onClick={() => markStudioReturn("room")} className="flex h-9 items-center rounded-xl px-4 text-sm font-bold text-white" style={{ background: NAVY }} data-testid="golive-youtube-connect">Connect YouTube</a>
                <button type="button" onClick={() => setPasting(true)} className="text-[13px] font-semibold text-[#053877] underline decoration-[#98a2b3] underline-offset-2" data-testid="golive-youtube-paste">or paste a stream key</button>
              </div>
            )}
            {studio.youtube && <button type="button" onClick={() => void patch({ youtubeOn: !studio.youtubeOn })} disabled={busy !== ""} aria-pressed={ytOn} className={`h-9 shrink-0 rounded-xl px-3 text-sm font-bold disabled:opacity-60 sm:px-4 ${ytOn ? "text-white" : "border border-[#d0d5dd] bg-white"}`} style={ytOn ? { background: NAVY } : undefined} data-testid="golive-youtube">{ytOn ? "Selected" : "Select"}</button>}
          </div>
          {!studio.youtube && (!canConnect || pasting) && <div className="mt-3 sm:pl-[60px]"><YoutubeKeyForm compact onSaved={() => { if (!studio.youtubeOn) void patch({ youtubeOn: true }); }} /></div>}
        </div>
        <GoLiveLinkedinRow />
        <div className={`rounded-2xl border p-4 ${studio.streams.some((s) => s.on) ? "border-2 border-[#053877] bg-[#f5f8fd] p-[15px]" : "border-[#e4e7ec]"}`}>
          {/* On phones Add one drops under the name, as Connect does, so the name keeps to one or two lines (PM, 4 Dec). */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className={`${icon} bg-[#eef3fb] text-[#053877]`}><Plus className="h-5 w-5" /></div>
            <div className="min-w-0 flex-1"><p className="font-semibold">{li?.can ? "Facebook, Twitch and more" : "Facebook, LinkedIn, Twitch and more"}</p><p className="text-[13px] text-[#475467]">With a stream key from that site.</p></div>
            <div className="w-full pl-[60px] sm:w-auto sm:pl-0"><button type="button" onClick={onAdd} className="h-9 rounded-xl border border-[#d0d5dd] bg-white px-4 text-sm font-semibold" data-testid="golive-add-key">Add one</button></div>
          </div>
          {studio.streams.length > 0 && (
            <ul className="mt-3 space-y-1.5 pl-[60px]">
              {studio.streams.map((s) => (
                <li key={s.id} className="flex items-center gap-2 text-sm">
                  <label className="flex flex-1 cursor-pointer items-center gap-2"><input type="checkbox" checked={s.on} onChange={() => void patch({ toggleStream: s.id })} disabled={busy !== ""} className="h-4 w-4 accent-[#053877]" /><span className="font-semibold">{s.name}</span></label>
                  <button type="button" onClick={() => { if (window.confirm(`Remove the ${s.name} key?`)) void patch({ removeStream: s.id }); }} className="text-xs font-semibold text-[#667085] hover:text-[#b42318]">Remove</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {studio.canRecord && (
        <label className={`mt-4 flex items-start gap-3 rounded-2xl border p-4 border-[#e4e7ec] bg-white ${studio.recording ? "" : "cursor-pointer"}`} data-testid="golive-record-row">
          <input type="checkbox" checked={recordToo} disabled={!!studio.recording || busy !== ""} onChange={(e) => setAlsoRecord(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#067647]" data-testid="golive-also-record" />
          <span className="min-w-0">
            <span className="block font-semibold">Also record to my Library</span>
            <span className="block text-[13px] text-[#475467]">{studio.recording ? "You're already recording. It keeps going." : recordToo ? "Your episode and clips start from the recording. Uncheck to stream only." : "Streaming only. You can press Record at the top any time."}</span>
          </span>
        </label>
      )}
      <label className="mt-5 block text-sm font-semibold" htmlFor="live-title">Title of your show</label>
      <input id="live-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} className="mt-1.5 h-12 w-full rounded-xl border border-[#d0d5dd] px-4 text-[15px] outline-none focus:border-[#053877] focus:ring-2 focus:ring-[#053877]/15" />
      {ytOn && studio.youtubeKey && <p className="mt-1.5 text-[13px] text-[#667085]" data-testid="golive-yt-title-note">On YouTube it goes live under your channel's default title, set in YouTube Studio.</p>}
      {liOn && <p className="mt-1.5 text-[13px] text-[#667085]" data-testid="golive-li-note">LinkedIn ends a live video at 4 hours.</p>}
      {error && <p className="mt-3 text-sm font-medium text-[#b42318]">{error}</p>}
      <div className="mt-6 flex items-center justify-end gap-3">
        {!anyOn && <p className="mr-auto text-[13px] text-[#667085]">Pick your page, YouTube or a key to go live.</p>}
        <button type="button" onClick={onClose} className="h-12 rounded-xl px-5 text-[15px] font-semibold text-[#344054] hover:bg-[#f2f4f7]">Not yet</button>
        <button type="button" onClick={() => void start()} disabled={!anyOn || busy !== ""} className="flex h-12 items-center gap-2 rounded-xl bg-[#d92d20] px-6 text-[15px] font-bold text-white shadow-[0_4px_12px_rgba(217,45,32,0.28)] disabled:opacity-50 disabled:shadow-none" data-testid="golive-start">
          {busy === "go" && <Loader2 className="h-4 w-4 animate-spin" />}{recordToo && !studio.recording ? "Go live and record" : "Go live"}
        </button>
      </div>
    </Sheet>
  );
}

/**
 * Go live for a co-host (22 Dec): where the show goes is the host's (their keys and Connections), so it's listed, not
 * picked. Title, Also record, and Go live work as the host's.
 */
function CohostGoLiveSheet({ studio, onClose }: { studio: Studio; onClose: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [title, setTitle] = useState(`${studio.name} · ${today()}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [alsoRecord, setAlsoRecord] = useState(true);
  const recordToo = !!studio.recording || (alsoRecord && studio.canRecord);
  const set = (s: Studio) => qc.setQueryData(["/api/host/my-studio"], s);
  const goes = [
    ...(studio.livePage?.on ? [{ id: "page", name: "The show's watch page", icon: <img src="/icons/mv-mark.png" alt="" aria-hidden className="h-9 w-9 rounded-lg object-cover" /> }] : []),
    ...(studio.youtube && studio.youtubeOn ? [{ id: "yt", name: "YouTube", icon: <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white ring-1 ring-black/10"><BrandMark brand="youtube" className="h-5 w-5" /></span> }] : []),
    ...studio.streams.filter((s) => s.on).map((s) => ({ id: s.id, name: s.name, icon: <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#eef3fb] text-[#053877]"><MonitorUp className="h-[18px] w-[18px]" /></span> })),
  ];
  const start = async () => {
    setBusy(true); setError("");
    try {
      if (recordToo && !studio.recording) set((await (await apiRequest("POST", "/api/host/my-studio/record", { on: true })).json()) as Studio);
      set((await (await apiRequest("POST", "/api/host/my-studio/live", { on: true, title: title.trim() || studio.name })).json()) as Studio);
      toast(recordToo ? { title: "You're live", description: "It's recording to the host's Library too." } : { title: "You're live", description: "Not recording. Press Record at the top any time." });
      onClose();
    } catch (e) { setError(say(e)); setBusy(false); }
  };
  return (
    <Sheet onClose={onClose} width={520} testId="go-live-sheet">
      <h2 className="text-[22px] font-bold tracking-tight">Go live</h2>
      <p className="mt-1 text-[15px] text-[#475467]">The host picks where the show goes.</p>
      <ul className="mt-5 space-y-2" data-testid="golive-cohost-where">
        {goes.map((g) => (
          <li key={g.id} className="flex items-center gap-3 rounded-xl border border-[#e4e7ec] px-3 py-2.5">
            {g.icon}<span className="min-w-0 flex-1 truncate font-semibold">{g.name}</span><Check className="h-[18px] w-[18px] shrink-0 text-[#067647]" aria-label="On" />
          </li>
        ))}
      </ul>
      {studio.canRecord && (
        <label className={`mt-4 flex items-start gap-3 rounded-2xl border border-[#e4e7ec] bg-white p-4 ${studio.recording ? "" : "cursor-pointer"}`}>
          <input type="checkbox" checked={recordToo} disabled={!!studio.recording || busy} onChange={(e) => setAlsoRecord(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#067647]" data-testid="golive-also-record" />
          <span className="min-w-0">
            <span className="block font-semibold">Also record the show</span>
            <span className="block text-[13px] text-[#475467]">{studio.recording ? "It's already recording. It keeps going." : recordToo ? "It goes to the host's Library for the episode and clips." : "Streaming only. You can press Record at the top any time."}</span>
          </span>
        </label>
      )}
      <label className="mt-5 block text-sm font-semibold" htmlFor="live-title">Title of the show</label>
      <input id="live-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} className="mt-1.5 h-12 w-full rounded-xl border border-[#d0d5dd] px-4 text-[15px] outline-none focus:border-[#053877] focus:ring-2 focus:ring-[#053877]/15" />
      {error && <p className="mt-3 text-sm font-medium text-[#b42318]">{error}</p>}
      <div className="mt-6 flex items-center justify-end gap-3">
        <button type="button" onClick={onClose} className="h-12 rounded-xl px-5 text-[15px] font-semibold text-[#344054] hover:bg-[#f2f4f7]">Not yet</button>
        <button type="button" onClick={() => void start()} disabled={busy || !goes.length} className="flex h-12 items-center gap-2 rounded-xl bg-[#d92d20] px-6 text-[15px] font-bold text-white shadow-[0_4px_12px_rgba(217,45,32,0.28)] disabled:opacity-50 disabled:shadow-none" data-testid="golive-start">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}{recordToo && !studio.recording ? "Go live and record" : "Go live"}
        </button>
      </div>
    </Sheet>
  );
}

function SettingsSheet({ owner, onClose, blur }: { owner: boolean; onClose: () => void; blur: ReactNode }) {
  return (
    <Sheet onClose={onClose} width={480} testId="studio-settings">
      <h2 className="text-[22px] font-bold tracking-tight">Settings</h2>
      <p className="mt-1 text-[15px] text-[#475467]">Pick the camera, mic and speakers this computer uses.</p>
      <div className="mt-5 space-y-4">
        <DevicePick kind="videoinput" label="Camera" />
        <div>{blur}</div>
        <DevicePick kind="audioinput" label="Microphone" />
        <DevicePick kind="audiooutput" label="Speakers" />
      </div>
      {owner && <PracticeShownSwitch />}
      {/* The Recording panel's Library link lives here now (Andrew, 17 Dec: "Leave it in the studio as well"). */}
      {owner && (
        <a href="/host/dashboard/library" target="_blank" rel="noreferrer" className="mt-5 flex items-center justify-between rounded-xl border border-[#e4e7ec] px-4 py-3 text-[15px] font-semibold hover:bg-[#f9fafb]" data-testid="settings-library">
          <span><span className="block">Open your Library</span><span className="block text-[13px] font-normal text-[#475467]">Your recordings, a minute or two after you stop.</span></span>
          <ExternalLink className="h-4 w-4 shrink-0 text-[#475467]" />
        </a>
      )}
      <button type="button" onClick={onClose} className="mt-6 h-11 w-full rounded-xl text-[15px] font-bold text-white" style={{ background: NAVY }}>Done</button>
    </Sheet>
  );
}

/** Settings' on/off for the practice guest (Andrew, 19 Dec): off hides it everywhere in the studio, on brings it back. */
function PracticeShownSwitch() {
  const on = usePracticeShown();
  return (
    <div className="mt-5 flex items-center justify-between gap-4 rounded-xl border border-[#e4e7ec] px-4 py-3" data-testid="settings-practice">
      <span className="min-w-0">
        <span className="block text-[15px] font-semibold">Show the practice guest</span>
        <span className="block text-pretty text-[13px] text-[#475467]">Rehearse or try your scenes. Only you see it.</span>
      </span>
      <button type="button" role="switch" aria-checked={on} aria-label="Show the practice guest" onClick={() => practiceShown.set(!on)} className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? "bg-[#053877]" : "bg-[#d0d5dd]"}`} data-testid="settings-practice-switch">
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
      </button>
    </div>
  );
}

function DevicePick({ kind, label }: { kind: MediaDeviceKind; label: string }) {
  const { devices, activeDeviceId, setActiveMediaDevice } = useMediaDeviceSelect({ kind });
  const list = useMemo(() => devices.filter((d) => d.deviceId), [devices]);
  if (!list.length) return null;
  return (
    <label className="block">
      <span className="text-sm font-semibold">{label}</span>
      <Select wrap="mt-1.5 w-full" value={activeDeviceId} onChange={(e) => void setActiveMediaDevice(e.target.value)} className="h-11 rounded-xl border border-[#d0d5dd] bg-white pl-3 text-sm">
        {list.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || label}</option>)}
      </Select>
    </label>
  );
}
