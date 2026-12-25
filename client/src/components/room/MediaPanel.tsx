import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Check, Loader2, Music2, Play, Plus, Repeat, Square, Trash2, Upload, Volume2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { warmClipSound } from "./clipSound";
import { BACKGROUNDS, LIMITS, backgroundShelf, clipSceneOf, isPresenting, sceneLive, type AssetKind, type Background, type LibraryItem, type LibrarySource, type MusicItem, type PlaySlot, type RoomKit, type SoundItem, type VideoClip } from "./look";
import { AddFile, LogoSection, Removable, Swatch } from "./LookPanel";
import { useAllStudios } from "./allStudios";
import { Select } from "./Select";
import { MediaTile } from "./ScenesPanel";

/**
 * Media (Studio phase 3, 21 Nov; Studio v2 layout, 26 Nov): the logo and where it shows, video clips (intro and
 * outro are tagged clips, each with Loop), our ready-made cards and the countdown, and the background of the scene
 * on stage. Banners and Sounds have their own places on the rail (BannersPanel, SoundsPanel). Sounds and music play
 * through the studio's player, so everyone hears them and they're in the recording.
 */
const label = "mt-6 text-xs font-bold uppercase tracking-[0.06em] text-[#667085]";
const EVERYONE = "Everyone in your studio hears it, and it goes into your recording and live show.";
const mmss = (sec?: number) => (sec ? `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}` : "");

/** Our cards, drawn live in your style. They never switch a scene. */
const CARDS: { slot: PlaySlot; title: string; short: string }[] = [
  { slot: "brb", title: "Be right back", short: "Be right back" },
  { slot: "soon", title: "Starting soon", short: "Starting soon" },
  { slot: "thanks", title: "Thank you for watching", short: "Thank you" },
];

export function MediaPanel({ kit, airing, fallback }: { kit: RoomKit; /** Recording or live: a clip plays on stage. Before that it becomes a scene. */ airing: boolean; /** The show's own icon for the logo row (their cover, else our tile). */ fallback?: string }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-6 pt-5" data-testid="media-panel">
      <p className="text-lg font-bold tracking-tight">Media</p>
      <p className="mt-0.5 text-balance text-[13px] text-[#667085]">{airing ? "A clip asks first. Everything else shows on the stage right away." : "A clip becomes a scene. Everything else shows on the stage right away."}</p>

      <p className={label}>Logo</p>
      <LogoSection kit={kit} fallback={fallback} />

      <p className={label}>Video clips</p>
      <Clips kit={kit} airing={airing} />

      <p className={label}>Background</p>
      <SceneBackground kit={kit} />
    </div>
  );
}

/** Sounds (Studio v2, 26 Nov: its own place on the rail): the pads and the background music. */
export function SoundsPanel({ kit }: { kit: RoomKit }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-6 pt-5" data-testid="sounds-panel">
      <p className="text-lg font-bold tracking-tight">Sounds</p>
      <p className="mt-0.5 text-[13px] text-[#667085]">{EVERYONE}</p>

      <p className={label}>Sound pads</p>
      <Sounds kit={kit} />

      <p className={label}>Background music</p>
      <MusicList kit={kit} />
    </div>
  );
}

/* ── Video clips: uploads (intro and outro are tagged ones), our cards, the countdown ── */

function Clips({ kit, airing }: { kit: RoomKit; airing: boolean }) {
  const look = kit.look!;
  const videos = look.videos ?? [];
  const playing = kit.live.playing;
  // During a show a clip takes two presses (Andrew, 25 Dec), so a stray click can't put a video in front of viewers:
  // the first asks "Play now?" for a few seconds, the second puts it on stage. Stopping one is still one press.
  const [armed, setArmed] = useState<string | null>(null);
  const all = useAllStudios(kit);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(null), 4000);
    return () => window.clearTimeout(t);
  }, [armed]);
  useEffect(() => { if (!airing) setArmed(null); }, [airing]);
  // A plain clip plays on the Presenting scene, once unless its Loop is on, like Present's Video file (Andrew, 24 Nov).
  const onAir = sceneLive(look, kit.live);
  const presented = !playing && isPresenting(onAir) ? onAir?.media?.id : undefined;
  const setClip = (id: string, p: Partial<VideoClip>) => kit.change((l) => {
    let vs = (l.videos ?? []).map((v) => (v.asset.id === id ? { ...v, ...p } : v));
    // One intro and one outro: tagging a clip untags the old one.
    if (p.role) vs = vs.map((v) => (v.asset.id !== id && v.role === p.role ? { ...v, role: "" as const } : v));
    const pick = (r: "intro" | "outro") => vs.find((v) => v.role === r)?.asset ?? null;
    // Loop here is also the Loop of the scene this clip became.
    const scenes = p.loop === undefined ? l.scenes : l.scenes.map((s) => (s.media?.id === id && !isPresenting(s) ? { ...s, loop: p.loop } : s));
    return { ...l, scenes, videos: vs, intro: pick("intro"), outro: pick("outro") };
  });
  return (
    <div className="mt-2.5 flex flex-col gap-2" data-testid="media-clips">
      {videos.map((v) => {
        const slot = v.role || null;
        const on = slot ? playing?.slot === slot : presented === v.asset.id;
        const scene = clipSceneOf(look, v.asset.id);
        const asking = airing && !on && armed === v.asset.id;
        return (
          <div key={v.asset.id} className={`flex items-center gap-2 rounded-xl border px-2 py-2 ${on ? "border-[#053877] bg-[#f5f8fd]" : "border-[#e4e7ec]"}`} data-testid="clip-row">
            {/* The clip's own frame with its length on it, like a clip tile (Andrew, 24 Nov). */}
            <MediaTile a={v.asset} className="!rounded-[7px] h-[45px] w-20 shrink-0" />
            {/* The name has the whole width, on up to two lines; what you can do with the clip sits under it (Andrew, 24 Dec:
                "there are some features that you can't see, like deleting a piece of media"). The length is on the picture. */}
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-baseline gap-1.5">
                <p className="line-clamp-2 min-w-0 flex-1 text-[13px] font-semibold leading-snug [overflow-wrap:anywhere]" title={v.asset.name}>{v.asset.name || "Video"}</p>
                {on && <span className="shrink-0 whitespace-nowrap text-[11px] font-semibold text-[#053877]">Playing</span>}
              </div>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1 text-xs text-[#667085]">
                <Select value={v.role} onChange={(e) => { if (e.target.value === "all") { void all.add(v.asset.id); return; } setClip(v.asset.id, { role: e.target.value as VideoClip["role"] }); }} aria-label="Use as" small wrap="w-[68px] shrink-0" className="h-6 rounded-md border border-[#e4e7ec] bg-white pl-2 text-[11px]">
                  <option value="">Clip</option><option value="intro">Intro</option><option value="outro">Outro</option>
                  {all.can && <optgroup label="Your studios"><option value="all">Add to all studios</option></optgroup>}
                </Select>
                <span className="ml-auto flex shrink-0 items-center gap-1">
                {/* Kept in place while the button asks, so nothing moves from under the pointer. */}
                <span className={`flex items-center gap-1 ${asking ? "invisible" : ""}`}>
                <button type="button" onClick={() => { if (window.confirm("Delete this clip?")) void kit.removeAsset("video", v.asset.id); }} aria-label="Delete clip" title="Delete" className="flex h-8 w-8 shrink-0 items-center justify-center text-[#101828] hover:text-[#b42318]"><Trash2 className="h-4 w-4" /></button>
                <LoopButton on={v.loop} onClick={() => setClip(v.asset.id, { loop: !v.loop })} />
                </span>
                {/* Setting up, a clip never goes on stage by itself: it becomes a scene (Andrew, 24 Dec). One that's on stage can still be stopped. */}
                {!airing && !on ? <SceneButton n={scene?.n} label={v.asset.name || "this clip"} onClick={() => kit.addClipScene(v)} /> : <PlayButton on={on} asking={asking} label={slot ?? (v.asset.name || "this clip")} onClick={() => {
                  if (airing && !on && !asking) { setArmed(v.asset.id); return; }
                  setArmed(null);
                  if (slot) { kit.play(on ? null : slot); return; }
                  if (on) { kit.stopPresenting(); return; }
                  void warmClipSound().catch(() => {});
                  kit.present(v.asset, v.loop);
                }} />}
                </span>
              </div>
            </div>
          </div>
        );
      })}
      {/* No clips yet: lead with the upload (Andrew, 1 Dec: "upload media if there are none"). */}
      {!videos.length && (
        <div className="rounded-xl border border-[#e4e7ec] bg-[#f9fafb] p-3" data-testid="media-clips-empty">
          <p className="text-[13px] font-semibold text-[#101828]">No video clips yet</p>
          <p className="mb-2.5 mt-0.5 text-[12px] leading-snug text-[#667085]">Upload a video to play on stage, as a clip, your intro or your outro.</p>
          <RightsUpload kind="video" accept="video/*" kit={kit} label="Upload media" primary />
        </div>
      )}
      {videos.length > 0 && videos.length < 12 && <RightsUpload kind="video" accept="video/*" kit={kit} label="Upload a clip" />}

      <p className={label}>Ready-made</p>
      <div className="grid grid-cols-3 gap-1.5">
        {CARDS.map((c) => {
          const on = playing?.slot === c.slot;
          return (
            <button key={c.slot} type="button" onClick={() => kit.play(on ? null : c.slot)} aria-pressed={on} aria-label={on ? `Stop ${c.title}` : `Show ${c.title}`} className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-1 py-1.5 text-center text-[11.5px] font-bold leading-tight ${on ? "border-[#053877] bg-[#053877] text-white" : "border-[#e4e7ec] bg-white text-[#344054] hover:border-[#98a2b3]"}`} data-testid={`card-${c.slot}`}>
              {on ? <Square className="h-3 w-3 fill-current" /> : <Play className="h-3 w-3 fill-current text-[#053877]" />}
              {c.short}
            </button>
          );
        })}
      </div>
      <p className={label}>Countdown</p>
      <Countdown kit={kit} />
    </div>
  );
}

/** The countdown ends on "We're starting" and lights up the next scene. The host takes it; it never switches on its own. */
function Countdown({ kit }: { kit: RoomKit }) {
  const look = kit.look!;
  const [minutes, setMinutes] = useState(5);
  const playing = kit.live.playing;
  const on = playing?.slot === "countdown";
  const scenes = [...look.scenes].sort((a, b) => a.n - b.n);
  const cur = sceneLive(look, kit.live);
  const next = scenes[(scenes.findIndex((s) => s.id === cur?.id) + 1) % scenes.length];
  const nextName = look.scenes.find((s) => s.id === (on ? playing?.next : next?.id))?.name;
  return (
    <div className={`rounded-xl border px-3 py-2.5 ${on ? "border-[#053877] bg-[#f5f8fd]" : "border-[#e4e7ec]"}`} data-testid="card-countdown">
      {/* Its name is the section's label above (Studio v2); the minutes and Start here. */}
      <div className="flex items-center gap-2">
        {!on && (
          <Select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="Minutes" wrap="flex-1" className="h-8 rounded-lg border border-[#d0d5dd] bg-white pl-2.5 text-[12px]">
            {[1, 2, 3, 5, 10, 15].map((m) => <option key={m} value={m}>{m} minute{m > 1 ? "s" : ""}</option>)}
          </Select>
        )}
        <button type="button" onClick={() => kit.play(on ? null : "countdown", on ? undefined : { minutes, next: next?.id })} className={`h-8 shrink-0 rounded-lg px-3 text-[12px] font-bold ${on ? "ml-auto bg-[#053877] text-white" : "border border-[#053877] text-[#053877] hover:bg-[#eef3fb]"}`} data-testid="countdown-start">{on ? "Stop" : "Start"}</button>
      </div>
      <p className="mt-1 text-[11px] leading-snug text-[#667085]">Ends on "We're starting".{nextName ? ` Then switch to ${nextName} when you're ready.` : ""}</p>
    </div>
  );
}

/* ── Background for the scene on stage ── */

function SceneBackground({ kit }: { kit: RoomKit }) {
  const look = kit.look!;
  const scene = sceneLive(look, kit.live);
  const bg = scene?.look?.background ?? look.background;
  const same = (a: Background, b: Background) => (a.kind === "color" && b.kind === "color" ? a.value === b.value : a.kind === "image" && b.kind === "image" && a.asset.id === b.asset.id);
  const use = (b: Background) => scene && kit.change((l) => ({ ...l, scenes: l.scenes.map((s) => (s.id === scene.id ? { ...s, look: { ...s.look, background: b } } : s)) }));
  const all = () => kit.change((l) => ({ ...l, background: bg, scenes: l.scenes.map((s) => ({ ...s, look: { ...s.look, background: bg } })) }));
  const differs = look.scenes.some((s) => !same(s.look?.background ?? look.background, bg));
  return (
    <>
      <p className="mt-1 text-[12px] text-[#667085]">For <strong className="text-[#344054]">{scene?.name ?? "this scene"}</strong>, the scene on stage</p>
      <div className="mt-2 flex flex-wrap gap-1.5" data-testid="media-background">
        {(["blue", "dark", "light"] as const).map((c) => (
          <Swatch key={c} on={same(bg, { kind: "color", value: c })} onClick={() => use({ kind: "color", value: c })} label={c[0].toUpperCase() + c.slice(1)} className="h-10 w-12" style={{ background: BACKGROUNDS[c] }} />
        ))}
        {backgroundShelf(look).map((a) => (
          <Removable key={a.id} onRemove={() => { if (window.confirm("Delete this picture?")) void kit.removeAsset("background", a.id); }}>
            <Swatch on={same(bg, { kind: "image", asset: a })} onClick={() => use({ kind: "image", asset: a })} label={`Use ${a.name || "this picture"}`} className="h-10 w-12" style={{ background: `center / cover url("${a.url}")` }} />
          </Removable>
        ))}
        {backgroundShelf(look).length < LIMITS.backgrounds && <AddFile kind="background" accept="image/png,image/jpeg,image/webp" kit={kit} label="Add a picture" className="h-10 w-10" onAdded={(a) => use({ kind: "image", asset: a })} />}
      </div>
      {look.scenes.length > 1 && (differs
        ? <button type="button" onClick={all} className="mt-2 self-start text-[12px] font-semibold text-[#053877] hover:underline" data-testid="background-all">Use on all scenes</button>
        : <p className="mt-2 text-[12px] text-[#98a2b3]">All your scenes use this background.</p>)}
    </>
  );
}

/* ── Sounds and music ── */

/** Our CC0 / public-domain library (only items with a full licence line are listed; it can be empty). */
function useLibrary() {
  return useQuery<{ items: LibraryItem[] }>({ queryKey: ["/api/host/room/library"], staleTime: 300_000, retry: false, queryFn: async () => (await apiRequest("GET", "/api/host/room/library")).json() }).data?.items ?? [];
}
const LIMIT = 12;

/** The credit on a music bed, on its row and while it plays (CC BY needs it): "Music: HoliznaCC0 · CC BY 4.0". */
const musicCredit = (s: LibrarySource) => s.credit?.trim() || `Music: ${s.artist} · ${s.licence}`;

/** Add one of our library items that isn't in the studio yet. */
function AddFromLibrary({ items, onAdd, what }: { items: LibraryItem[]; onAdd: (x: LibraryItem) => void; what: string }) {
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#98a2b3] bg-white text-[13px] font-semibold text-[#475467] hover:bg-[#f9fafb]" data-testid={`library-${what}`}><Plus className="h-4 w-4" /> Add free {what}</button>;
  return (
    <div className="rounded-xl border border-[#e4e7ec] bg-[#fcfcfd] p-1.5" data-testid={`library-${what}-list`}>
      {items.map((x) => (
        <button key={x.id} type="button" onClick={() => { onAdd(x); if (items.length === 1) setOpen(false); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-white">
          <Plus className="h-3.5 w-3.5 shrink-0 text-[#053877]" />
          <span className="min-w-0 flex-1"><span className="line-clamp-2 text-[13px] font-semibold leading-snug [overflow-wrap:anywhere]">{x.name}</span><span className="line-clamp-2 text-[11px] text-[#667085]">{x.kind === "music" ? musicCredit(x.source) : `${x.source.artist} · ${x.source.licence}`}</span></span>
        </button>
      ))}
      <button type="button" onClick={() => setOpen(false)} className="mt-1 h-8 w-full text-[12px] font-semibold text-[#475467]">Done</button>
    </div>
  );
}

function Sounds({ kit }: { kit: RoomKit }) {
  const look = kit.look!;
  const pads = look.sounds ?? [];
  const lib = useLibrary().filter((x) => x.kind === "sound" && !pads.some((p) => p.id === x.id));
  const [flash, setFlash] = useState("");
  const hit = (id: string) => { kit.playSound(id); setFlash(id); window.setTimeout(() => setFlash((f) => (f === id ? "" : f)), 700); };
  const drop = (x: SoundItem) => {
    if (!window.confirm(`Take ${x.name || "this sound"} off your pads?`)) return;
    if (x.source) kit.change((l) => ({ ...l, sounds: (l.sounds ?? []).filter((p) => p.id !== x.id) }));
    else void kit.removeAsset("sound", x.asset.id);
  };
  return (
    <div className="mt-2.5 flex flex-col gap-2" data-testid="media-sounds">
      {pads.length > 0 ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-1.5">
          {pads.map((x) => (
            <div key={x.id} className="relative">
              <button type="button" onClick={() => hit(x.id)} title={x.source ? `${x.source.title} · ${x.source.artist} · ${x.source.licence}` : "Your upload"} className={`flex h-12 w-full items-center justify-center rounded-xl border pl-2 pr-7 text-center text-[12px] font-bold leading-tight transition-colors ${flash === x.id ? "border-[#053877] bg-[#053877] text-white" : "border-[#e4e7ec] bg-white text-[#344054] hover:border-[#98a2b3]"}`} data-testid="sound-pad"><span className="line-clamp-2 min-w-0 break-words">{x.name || "Sound"}</span></button>
              <button type="button" onClick={() => drop(x)} aria-label={`Remove ${x.name || "this sound"}`} title="Remove" className={`absolute right-0.5 top-1/2 -translate-y-1/2 rounded-md p-1 ${flash === x.id ? "text-white" : "text-[#101828] hover:text-[#b42318]"}`} data-testid="sound-remove"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          ))}
        </div>
      ) : <p className="rounded-xl bg-[#f9fafb] px-3 py-2.5 text-[12px] text-[#667085]">No sounds yet. Upload one, and it becomes a pad you press on air.</p>}
      {pads.length > 0 && <Volume value={Math.round((look.soundVolume ?? 0.8) * 100)} onChange={(v) => kit.change((l) => ({ ...l, soundVolume: v / 100 }))} />}
      {pads.some((x) => x.source) && <p className="text-[11px] text-[#98a2b3]">Free sounds from {pads.filter((x) => x.source).map((x) => x.source!.site).filter((v, i, a) => a.indexOf(v) === i).join(", ")}, each {pads.find((x) => x.source)!.source!.licence}. Hover a pad for its source.</p>}
      {pads.length < LIMIT && <AddFromLibrary items={lib} what="sounds" onAdd={(x) => kit.change((l) => ({ ...l, sounds: [...(l.sounds ?? []), { id: x.id, name: x.name, asset: x.asset, source: x.source }].slice(0, LIMIT) }))} />}
      {pads.length < LIMIT && <RightsUpload kind="sound" accept="audio/*" kit={kit} label="Upload a sound" />}
    </div>
  );
}

function MusicList({ kit }: { kit: RoomKit }) {
  const look = kit.look!;
  const tracks = look.music ?? [];
  const lib = useLibrary().filter((x) => x.kind === "music" && !tracks.some((t) => t.id === x.id));
  const now = kit.live.music?.id ?? null;
  const loop = look.musicLoop !== false;
  const drop = (x: MusicItem) => {
    if (!window.confirm(`Take ${x.name || "this track"} off your list?`)) return;
    if (now === x.id) kit.playMusic(null); // it's playing: stop it first
    if (x.source) kit.change((l) => ({ ...l, music: (l.music ?? []).filter((t) => t.id !== x.id) }));
    else void kit.removeAsset("music", x.asset.id);
  };
  return (
    <div className="mt-2.5 flex flex-col gap-2" data-testid="media-music">
      {!tracks.length && <p className="rounded-xl bg-[#f9fafb] px-3 py-2.5 text-[12px] text-[#667085]">No music yet. Upload a track you have the rights to use, and it plays under your show.</p>}
      {tracks.map((x) => {
        const on = now === x.id;
        return (
          <div key={x.id} className={`flex items-center gap-2 rounded-xl border px-2 py-2 ${on ? "border-[#053877] bg-[#f5f8fd]" : "border-[#e4e7ec]"}`} data-testid="music-row">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[7px] bg-[#eef3fb] text-[#053877]"><Music2 className="h-3.5 w-3.5" /></div>
            <div className="min-w-0 flex-1"><p className="line-clamp-2 text-[13px] font-semibold leading-snug [overflow-wrap:anywhere]" title={x.name}>{x.name || "Track"}</p><p className="line-clamp-2 text-[11px] text-[#667085]">{on && "Playing now · "}{x.source ? musicCredit(x.source) : on ? "" : "Your upload"}</p></div>
            <button type="button" onClick={() => drop(x)} aria-label="Remove track" className="shrink-0 rounded-md p-1 text-[#101828] hover:text-[#b42318]"><Trash2 className="h-4 w-4" /></button>
            <PlayButton on={on} label={x.name || "this track"} onClick={() => kit.playMusic(on ? null : x.id)} />
          </div>
        );
      })}
      {tracks.length > 0 && (
        <div className="flex items-center gap-3">
          <div className="flex-1"><Volume value={Math.round((look.musicVolume ?? 0.25) * 100)} onChange={(v) => kit.change((l) => ({ ...l, musicVolume: v / 100 }))} /></div>
          <LoopButton on={loop} onClick={() => kit.change((l) => ({ ...l, musicLoop: !loop }))} />
        </div>
      )}
      {tracks.length < LIMIT && <AddFromLibrary items={lib} what="music" onAdd={(x) => kit.change((l) => ({ ...l, music: [...(l.music ?? []), { id: x.id, name: x.name, asset: x.asset, source: x.source }].slice(0, LIMIT) }))} />}
      {tracks.length < LIMIT && <RightsUpload kind="music" accept="audio/*" kit={kit} label="Upload your own music" />}
      <p className="text-[12px] leading-snug text-[#667085]">Music dips while someone talks. Everyone in your studio hears it.</p>
    </div>
  );
}

/* ── Small parts ── */

/** Their own clip, sound or music: they tick "I have the rights to use this" before choosing the file. */
function RightsUpload({ kind, accept, kit, label: l, primary }: { kind: AssetKind; accept: string; kit: RoomKit; label: string; /** The empty state's solid first step. */ primary?: boolean }) {
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [rights, setRights] = useState(false);
  const all = useAllStudios(kit);
  const [everywhere, setEverywhere] = useState(false); // Off every time: a file stays in this studio unless they say.
  const [pct, setPct] = useState<number | null>(null);
  const pick = async (f?: File) => {
    if (!f) return;
    setPct(0);
    try {
      const a = await kit.addAsset(kind, f, setPct, true);
      setOpen(false); setEverywhere(false);
      if (everywhere && all.can) void all.add(a.id);
    }
    catch (e) { toast({ title: "Couldn't add that file", description: (e as Error).message, variant: "destructive" }); }
    finally { setPct(null); if (input.current) input.current.value = ""; }
  };
  if (pct !== null) return <div className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#d0d5dd] text-[13px] font-semibold text-[#667085]"><Loader2 className="h-4 w-4 animate-spin" /> {pct}%</div>;
  if (!open && primary) return <button type="button" onClick={() => setOpen(true)} className="flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#053877] text-[13px] font-bold text-white hover:bg-[#04306a]" data-testid={`upload-${kind}`}><Upload className="h-4 w-4" /> {l}</button>;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#98a2b3] bg-white text-[13px] font-semibold text-[#475467] hover:bg-[#f9fafb]" data-testid={`upload-${kind}`}><Plus className="h-4 w-4" /> {l}</button>;
  return (
    <div className="rounded-xl border border-[#e4e7ec] bg-[#fcfcfd] p-3" data-testid={`upload-${kind}-rights`}>
      <input ref={input} type="file" accept={accept} className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
      <label className="flex items-start gap-2 text-[13px] font-semibold text-[#344054]">
        <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#053877]" data-testid="rights-tick" />
        I have the rights to use this
      </label>
      {all.can && (
        <label className="mt-2 flex items-start gap-2 text-[13px] font-semibold text-[#344054]">
          <input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#053877]" data-testid="all-studios-tick" />
          Add to all studios
        </label>
      )}
      <div className="mt-2.5 flex items-center gap-2">
        <button type="button" disabled={!rights} onClick={() => input.current?.click()} className="h-9 rounded-lg bg-[#053877] px-3.5 text-[13px] font-bold text-white disabled:opacity-40">Choose a file</button>
        <button type="button" onClick={() => setOpen(false)} className="h-9 px-2 text-[13px] font-semibold text-[#475467]">Cancel</button>
      </div>
    </div>
  );
}

/** `asking` widens it leftward into "Play now?", over its own place, so a second press lands where the first did. */
function PlayButton({ on, asking = false, label: l, onClick }: { on: boolean; asking?: boolean; label: string; onClick: () => void }) {
  return (
    <span className="relative h-8 w-8 shrink-0">
      <button type="button" onClick={onClick} aria-label={asking ? `Play ${l} now?` : on ? `Stop ${l}` : `Play ${l}`} title={asking ? "Press again to put it on stage" : on ? "Stop" : "Play"} data-asking={asking || undefined}
        className={`absolute right-0 top-0 flex h-8 items-center justify-center whitespace-nowrap rounded-full ${asking ? "gap-1.5 bg-[#053877] px-3 text-[12px] font-bold text-white" : `w-8 ${on ? "bg-[#053877] text-white" : "border border-[#053877] text-[#053877] hover:bg-[#eef3fb]"}`}`}>
        {on ? <Square className="h-3 w-3 fill-current" /> : <Play className="h-3.5 w-3.5 translate-x-px fill-current" />}
        {asking && "Play now?"}
      </button>
    </span>
  );
}

/** Before a show: add the clip as a scene, or, once it has one, show which. */
function SceneButton({ n, label: l, onClick }: { n?: number; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={n ? `${l} is scene ${n}. Show me` : `Add ${l} as a scene`} title={n ? "Show me this scene" : "Add as a scene"} className={`flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[12px] font-bold text-[#053877] hover:bg-[#eef3fb] ${n ? "" : "border border-[#053877]"}`} data-testid="clip-scene">
      {n ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}{n ? `Scene ${n}` : "Add scene"}
    </button>
  );
}

function LoopButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  return <button type="button" onClick={onClick} aria-pressed={on} aria-label="Loop" title={on ? "Loops" : "Plays once"} className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${on ? "bg-[#eef3fb] text-[#053877]" : "text-[#98a2b3] hover:bg-[#f2f4f7]"}`}><Repeat className="h-4 w-4" /></button>;
}

function Volume({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <label className="mt-2 flex items-center gap-2 text-[12px] text-[#475467]">
      <Volume2 className="h-4 w-4 shrink-0" aria-hidden /><span className="sr-only">Volume</span>
      <input type="range" min={0} max={100} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-1 flex-1 accent-[#053877]" />
      <span className="w-7 text-right tabular-nums">{value}</span>
    </label>
  );
}
