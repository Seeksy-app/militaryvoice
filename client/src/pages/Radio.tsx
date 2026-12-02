import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { NavBar } from "@/components/NavBar";
import { SiteFooter } from "@/components/SiteFooter";
import { Check, Link2, Pause, Play, Radio as RadioIcon, Share2 } from "lucide-react";
import { useTheme } from "@/lib/theme";

// MilitaryVoices Radio for listeners: tune in. The live player (the same
// picture and sound the broadcast sends out, /dx/program?listen=1), what's on
// now and next, where else to watch, and the way in for podcasters
// (/radio/book). Server: /api/radio in server/booth.ts.

type Booking = { id: number; show: string; host: string; photo: string; about: string; startAtUtc: string; endAtUtc: string };
type Track = { title: string; artist: string; page: string; licence: string; credit: string };
type LoopTrack = { title: string; artist: string; credit: string; page: string; sec: number; url: string };
type Radio = { day: { eventId: number; name: string; startAtUtc: string; endAtUtc: string } | null; onAir: boolean; youtube: string; liveone: string; bookings: Booking[]; open?: OpenSlot[]; music?: Track[]; loop?: LoopTrack[] };
type DxSlot = { index: number; startAtUtc: string; past: boolean; taken: { id: number; show: string; host: string; photo: string; first: boolean; span: number } | null };
type DxDay = { eventId: number; name: string; startAtUtc: string; slotMinutes: number; closed: boolean; slots: DxSlot[] };

/**
 * Day and Night (Andrew, 1 Dec: "Yes, build it", exports/radio-daynight): the site's own light/dark theme picks the look.
 * Night is the navy artwork; Day is white with navy ink, the gold kept for the button. Labels are navy in Day: the darkened gold
 * read orange (Andrew, 1 Dec). The LIVE mark shows only while the studio is really live (/api/radio onAir).
 */
const NIGHT_HERO = { background: "radial-gradient(ellipse 70% 120% at 82% 50%, #0d3a8a 0%, #05175a 40%, #000741 75%)" };
const NIGHT_CARD = { background: "radial-gradient(ellipse 80% 90% at 50% 40%, #0d3a8a 0%, #05175a 55%, #000741 100%)" };
const ink = "text-[#000741] dark:text-white";
const sub = "text-[#475467] dark:text-white/80";
const accent = "text-[#000741] dark:text-[#F0A71F]";
/** "Radio" in the title: navy with a logo-yellow underline in Day (Andrew, 2 Dec: "C"); gold, no line, at Night. */
const radioWord ="text-[#000741] underline decoration-[#FAB713] decoration-[length:0.09em] underline-offset-[0.12em] [text-decoration-skip-ink:none] dark:text-[#F0A71F] dark:no-underline";
/** Solid red, only while on air; white on #D92D20 is 4.8:1. */
const liveMark = "inline-flex items-center gap-1.5 rounded-[4px] bg-[#D92D20] px-2 py-0.5 text-[11px] font-black uppercase leading-5 tracking-[0.14em] text-white";
const ghost = "bg-white text-[#000741] ring-1 ring-inset ring-[#e4e7ec] hover:bg-[#f2f4f7] dark:bg-white/10 dark:text-white dark:ring-0 dark:hover:bg-white/20";
const panel = "bg-[#f2f4f7] ring-1 ring-[#e4e7ec] dark:bg-white/[0.06] dark:ring-white/10";

const LICENCE_URL: Record<string, string> = { "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/" };
const creditLink = "underline underline-offset-2 hover:text-foreground";

/**
 * The station's music credit (Andrew via PM, 1 Dec: "Yes, go"). Built from /api/radio's `music`, so a bed swap
 * updates it; hidden when there is none. "levelled and mixed" stays: CC BY asks us to say the music was changed.
 */
function MusicCredit({ music }: { music?: Track[] }) {
  if (!music?.length) return null;
  const groups: { artist: string; licence: string; tracks: Track[] }[] = [];
  for (const t of music) {
    const g = groups.find((x) => x.artist === t.artist && x.licence === t.licence);
    if (g) g.tracks.push(t);
    else groups.push({ artist: t.artist, licence: t.licence, tracks: [t] });
  }
  return (
    <p className="mt-6 text-xs leading-relaxed text-muted-foreground" data-testid="radio-music-credit">
      Station music:{" "}
      {groups.map((g, gi) => (
        <span key={`${g.artist}|${g.licence}`}>
          {gi > 0 && "; "}
          {g.tracks.map((t, i) => (
            <span key={t.page || t.title}>
              {i > 0 && ", "}
              {t.page ? <a href={t.page} target="_blank" rel="noopener noreferrer" className={creditLink}>{t.title}</a> : t.title}
            </span>
          ))}{" "}
          by {g.artist} (
          {LICENCE_URL[g.licence] ? <a href={LICENCE_URL[g.licence]} target="_blank" rel="noopener noreferrer license" className={creditLink}>{g.licence}</a> : g.licence})
        </span>
      ))}
      , levelled and mixed under the station voice.
    </p>
  );
}
type OpenSlot = { eventId: number; slotIndex: number; startAtUtc: string; endAtUtc: string; encore: { show: string; host: string; photo: string } | null };

const ET = "America/New_York";
const hm = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: ET, hour: "numeric", minute: "2-digit" });
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: ET, weekday: "long", month: "long", day: "numeric" });

/** The program at 1920 wide, scaled into whatever width it's given. */
export function Player() {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(el.clientWidth / 1920);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-2xl ring-1 ring-white/10">
      <iframe title="MilitaryVoices Radio, live" src="/dx/program?listen=1" allow="autoplay" className="absolute left-0 top-0 origin-top-left border-0" style={{ width: 1920, height: 1080, transform: `scale(${scale})` }} />
    </div>
  );
}

/** A phone's "Add to Home Screen" on this page makes a Radio icon that opens straight to the station. */
function useRadioApp() {
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const before = link?.getAttribute("href") ?? null;
    link?.setAttribute("href", "/radio.webmanifest");
    const title = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    const titleBefore = title?.content ?? null;
    if (title) title.content = "MV Radio";
    return () => {
      if (link && before) link.setAttribute("href", before);
      if (title && titleBefore !== null) title.content = titleBefore;
    };
  }, []);
}

function ShareStation({ showId }: { showId: number }) {
  const [done, setDone] = useState<"" | "link" | "embed">("");
  const url = `https://www.militaryvoices.ai/radio${showId ? `?show=${showId}` : ""}`;
  const snippet = `<iframe src="https://www.militaryvoices.ai/radio/embed" width="560" height="340" style="border:0;max-width:100%" allow="autoplay" title="MilitaryVoices Radio"></iframe>`;
  const copy = async (text: string, what: "link" | "embed") => {
    try { await navigator.clipboard.writeText(text); } catch { /* the address is on the screen to copy by hand */ }
    setDone(what);
    setTimeout(() => setDone(""), 2500);
  };
  const share = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: "MilitaryVoices Radio", text: "Live From Anywhere: the live station for military and veteran voices.", url }); return; } catch { /* closed the sheet */ }
    }
    await copy(url, "link");
  };
  return (
    <div className="mt-5 flex flex-wrap items-center gap-3" data-testid="radio-share">
      <button type="button" onClick={share} className="inline-flex h-11 items-center gap-2 rounded-full bg-[#F0A71F] px-5 text-sm font-bold text-[#1a1200] hover:bg-[#f5b94a]" data-testid="radio-share-button">
        <Share2 className="h-4 w-4" /> Share the station
      </button>
      <button type="button" onClick={() => copy(url, "link")} className={`inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold ${ghost}`}>
        {done === "link" ? <><Check className="h-4 w-4" /> Link copied</> : <><Link2 className="h-4 w-4" /> Copy link</>}
      </button>
      <details className={`w-full text-sm ${sub}`}>
        <summary className={`cursor-pointer font-semibold ${ink}`}>Put it on your phone, or on your website</summary>
        <div className={`mt-3 space-y-3 rounded-xl p-4 ${panel}`}>
          <p><span className={`font-bold ${ink}`}>On your phone:</span> on an iPhone, tap Share, then Add to Home Screen. On Android, open the menu, then Add to Home screen. You get a Radio icon that opens right to the station.</p>
          <div>
            <p className={`font-bold ${ink}`}>On your website:</p>
            <p className="mt-1">Paste this where the player should go.</p>
            <code className="mt-2 block break-all rounded-lg bg-white p-3 text-xs text-[#000741] ring-1 ring-[#e4e7ec] dark:bg-black/40 dark:text-white dark:ring-0">{snippet}</code>
            <button type="button" onClick={() => copy(snippet, "embed")} className={`mt-2 inline-flex h-9 items-center gap-2 rounded-full px-4 text-xs font-semibold ${ghost}`}>
              {done === "embed" ? <><Check className="h-3.5 w-3.5" /> Copied</> : "Copy the code"}
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}

/**
 * Off air: the station's own music, on a tap (a browser won't start sound by itself). The tracks come from /api/radio's
 * `loop` and play one after another, round and round, with the one playing named and credited under the button.
 */
function LoopPlayer({ tracks, night }: { tracks: LoopTrack[]; night: boolean }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const t = tracks[i % tracks.length];
  // /api/radio refetches every minute with freshly signed links: a track keeps the link it started with, or the
  // music would stop each minute. The next track takes the newest link.
  const latest = useRef(tracks);
  latest.current = tracks;
  const [src, setSrc] = useState(() => t.url);
  useEffect(() => { setSrc(latest.current[i % latest.current.length].url); }, [i]);
  useEffect(() => { if (playing) void audio.current?.play().catch(() => setPlaying(false)); }, [src, playing]);
  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (playing) { a.pause(); setPlaying(false); } else { setPlaying(true); }
  };
  return (
    <div className={`relative aspect-video w-full overflow-hidden rounded-2xl shadow-xl ${night ? "ring-1 ring-white/10" : "bg-[#f2f4f7] ring-1 ring-[#e4e7ec]"}`} style={night ? NIGHT_CARD : undefined} data-testid="radio-loop">
      <img src="/logo-wave.png" alt="" className="absolute right-5 top-4 hidden h-5 w-auto sm:block" />
      <audio ref={audio} src={src} preload="none" onEnded={() => setI((n) => (n + 1) % tracks.length)} onPause={(e) => { if (!e.currentTarget.ended) setPlaying(false); }} onPlay={() => setPlaying(true)} />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center">
        <p className={`text-[11px] font-extrabold uppercase tracking-[0.16em] sm:text-xs sm:tracking-[0.2em] ${accent}`}>Station music until we're back</p>
        <button type="button" onClick={toggle} className="inline-flex items-center gap-3 rounded-full bg-[#F0A71F] px-6 py-3 text-xl font-black text-[#1a1200] shadow-lg hover:bg-[#f5b94a] sm:px-8 sm:py-4 sm:text-3xl" data-testid="radio-loop-play">
          {playing ? <><Pause className="h-6 w-6 fill-current sm:h-8 sm:w-8" /> Pause</> : <><Play className="h-6 w-6 fill-current sm:h-8 sm:w-8" /> Tap to listen</>}
        </button>
      </div>
      <p className={`absolute inset-x-0 bottom-3 px-4 text-center text-xs sm:bottom-4 sm:text-sm ${sub}`} data-testid="radio-loop-now">
        <span className={`font-bold ${ink}`}>{playing ? "Now playing: " : "Up first: "}</span>{t.credit.replace(/^Music:\s*/, "")}
      </p>
    </div>
  );
}

const weekOf = (iso: string) => {
  // The Monday (Eastern) of a day's week, as a key and a label.
  const d = new Date(new Date(iso).toLocaleString("en-US", { timeZone: ET }));
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return { key: d.toDateString(), label: d.toLocaleDateString("en-US", { month: "long", day: "numeric" }) };
};
const dayShort = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: ET, weekday: "short" });
const monthDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: ET, month: "short", day: "numeric" });

/**
 * Between Radio weeks (Andrew, 1 Dec: the relaunch shots): the weeks ahead as day tabs, each day's lineup with its open
 * half hours to claim. Open time ahead names nobody. From /api/dx?upcoming=1, the same days /radio/book books.
 */
function WeekLineup({ days, now }: { days: DxDay[]; now: number }) {
  const weeks = useMemo(() => {
    const out: { key: string; label: string; days: DxDay[] }[] = [];
    for (const d of [...days].sort((a, b) => Date.parse(a.startAtUtc) - Date.parse(b.startAtUtc))) {
      const w = weekOf(d.startAtUtc);
      const g = out.find((x) => x.key === w.key);
      if (g) g.days.push(d); else out.push({ ...w, days: [d] });
    }
    return out;
  }, [days]);
  const [wi, setWi] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const week = weeks[Math.min(wi, weeks.length - 1)];
  if (!week) return null;
  const day = week.days.find((d) => d.eventId === picked) ?? week.days[0];
  const openOf = (d: DxDay) => d.slots.filter((x) => !x.taken && !x.past).length;
  const slots = day.slots.filter((x) => !x.past && Date.parse(x.startAtUtc) + day.slotMinutes * 60_000 > now && (!x.taken || x.taken.first));
  const go = (n: number) => { setWi(n); setPicked(null); };
  return (
    <section data-testid="radio-week">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">The week of {week.label}</h2>
          <p className="text-sm text-muted-foreground">All times Eastern. Live shows and recorded episodes, with the station's intro and outro around them. Open time plays encores.</p>
        </div>
        <div className="flex w-full items-center justify-between gap-3 sm:w-auto sm:justify-end">
          {weeks.length > 1 && (wi > 0
            ? <button type="button" onClick={() => go(wi - 1)} className="whitespace-nowrap text-sm font-semibold underline underline-offset-4" data-testid="radio-week-prev">← <span className="sm:hidden">This week</span><span className="hidden sm:inline">Week of {weeks[wi - 1].label}</span></button>
            : <button type="button" onClick={() => go(wi + 1)} className="whitespace-nowrap text-sm font-semibold underline underline-offset-4" data-testid="radio-week-next"><span className="sm:hidden">Next week</span><span className="hidden sm:inline">Week of {weeks[wi + 1].label}</span> →</button>)}
          <a href="/radio/book" className="inline-flex h-10 items-center whitespace-nowrap rounded-full bg-[#F0A71F] px-5 text-sm font-bold text-[#1a1200] hover:bg-[#f5b94a]" data-testid="radio-book"><span className="hidden sm:inline">Podcasters: book your slot</span><span className="sm:hidden">Book your slot</span></a>
        </div>
      </div>
      <div role="tablist" aria-label="Days" className="mt-4 grid grid-cols-5 gap-2">
        {week.days.map((d) => {
          const on = d.eventId === day.eventId;
          return (
            <button key={d.eventId} type="button" role="tab" aria-selected={on} onClick={() => setPicked(d.eventId)}
              className={`rounded-xl border-2 px-1 py-2.5 text-center ${on ? "border-[#053877] bg-[#053877] text-white dark:border-[#F0A71F] dark:bg-[#F0A71F] dark:text-[#1a1200]" : "border-border bg-card hover:border-[#053877]/40"}`} data-testid={`radio-day-${d.eventId}`}>
              <span className="block text-xs font-bold uppercase tracking-wide opacity-80">{dayShort(d.startAtUtc)}</span>
              <span className="block whitespace-nowrap text-[15px] font-black leading-tight sm:text-xl">{monthDay(d.startAtUtc)}</span>
              <span className={`block text-xs ${on ? "opacity-80" : "text-muted-foreground"}`}>{d.closed ? "Closed" : `${openOf(d)} open`}</span>
            </button>
          );
        })}
      </div>
      <ul className="mt-4 divide-y divide-border rounded-2xl border border-border bg-card">
        {slots.map((x) => x.taken ? (
          <li key={x.index} className="flex items-center gap-4 p-4" data-testid={`radio-slot-${x.taken.id}`}>
            <span className="w-20 shrink-0 text-sm font-bold tabular-nums sm:w-24">{hm(x.startAtUtc)}</span>
            {x.taken.photo ? <img src={x.taken.photo} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" /> : <span className="hidden h-11 w-11 shrink-0 rounded-full bg-muted sm:block" />}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{x.taken.show}</span>
              {x.taken.host && x.taken.host !== x.taken.show && <span className="block truncate text-sm text-muted-foreground">with {x.taken.host}</span>}
            </span>
          </li>
        ) : (
          <li key={x.index} className="flex items-center gap-4 p-4" data-testid={`radio-open-${x.index}`}>
            <span className="w-20 shrink-0 text-sm font-bold tabular-nums sm:w-24">{hm(x.startAtUtc)}</span>
            <span className="hidden h-11 w-11 shrink-0 rounded-full bg-muted sm:block" />
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">Open time</span><span className="block truncate text-sm text-muted-foreground">This spot is open</span></span>
            {!day.closed && (
              <a href={`/radio/book?claim=${day.eventId}.${x.index}`} className="shrink-0 rounded-full border-2 border-[#F0A71F] px-3 py-1.5 text-sm font-bold text-foreground hover:bg-[#F0A71F] hover:text-[#1a1200] sm:px-4" data-testid={`radio-claim-${x.index}`}>
                <span className="hidden sm:inline">Claim this spot</span><span className="sm:hidden">Claim</span>
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function RadioPage() {
  useRadioApp();
  const { data } = useQuery<Radio>({ queryKey: ["/api/radio"], refetchInterval: 60_000 });
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  const shared = useMemo(() => Number(new URLSearchParams(window.location.search).get("show")) || 0, []);
  const day = data?.day;
  const live = !!day && now >= Date.parse(day.startAtUtc) && now < Date.parse(day.endAtUtc);
  const list = data?.bookings ?? [];
  const current = list.find((b) => now >= Date.parse(b.startAtUtc) && now < Date.parse(b.endAtUtc));
  const sharedShow = list.find((b) => b.id === shared);
  // Booked shows and open half hours in time order.
  const rows = useMemo(() => [
    ...list.map((b) => ({ kind: "show" as const, at: Date.parse(b.startAtUtc), b })),
    ...(data?.open ?? []).map((o) => ({ kind: "open" as const, at: Date.parse(o.startAtUtc), o })),
  ].sort((a, b) => a.at - b.at) as Array<{ kind: "show"; at: number; b: Booking; o?: never } | { kind: "open"; at: number; o: OpenSlot; b?: never }>, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const upNext = list.find((b) => Date.parse(b.startAtUtc) > now);
  // The day the API gives is over and no new one is set: it "aired".
  const aired = !!day && now >= Date.parse(day.endAtUtc);
  // Everyone who aired that day: booked shows and the encores in open time.
  const onDay = [...list.map((b) => ({ show: b.show, photo: b.photo })), ...(data?.open ?? []).flatMap((o) => (o.encore ? [o.encore] : []))];
  const faces = Array.from(new Set(onDay.map((a) => a.photo).filter(Boolean))).slice(0, 6);
  const shows = new Set(onDay.map((a) => a.show)).size;
  const night = useTheme().theme === "dark";
  // Off air with days ahead: the week's tabs and the station music (the relaunch shots Andrew said "Yes, build it" to).
  const { data: dx } = useQuery<{ days: DxDay[] }>({ queryKey: ["/api/dx?upcoming=1"], enabled: !live, staleTime: 60_000 });
  const ahead = !live && (dx?.days?.length ?? 0) > 0;
  const loop = data?.loop ?? [];

  return (
    <div className="min-h-screen bg-background">
      <NavBar />
      <section className={`relative overflow-hidden ${night ? "bg-[#000741] text-white" : "border-b border-[#e4e7ec] bg-white text-[#000741]"}`} style={night ? NIGHT_HERO : undefined} data-testid="radio-hero">
        <div className="relative mx-auto grid max-w-6xl items-center gap-8 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <p className="flex items-center gap-3 text-sm font-extrabold uppercase tracking-[0.2em]"><img src="/logo-wave.png" alt="" className="h-6 w-auto" /> MilitaryVoices</p>
            <h1 className="mt-4 text-5xl font-black leading-[0.95] tracking-[-0.03em] sm:text-7xl">MilitaryVoices <span className={radioWord} data-testid="radio-word">Radio</span></h1>
            {data?.onAir && <p className={`mt-5 ${liveMark}`} data-testid="radio-live"><span className="h-1.5 w-1.5 rounded-full bg-white" /> Live</p>}
            <p className="mt-5 max-w-lg text-xl font-bold leading-snug [text-wrap:pretty]">The live station for military and veteran voices, weekdays 7&nbsp;am&nbsp;– 10&nbsp;pm&nbsp;ET.</p>
            {live && current ? (
              <p className={`mt-5 text-base ${sub}`} data-testid="radio-now"><span className={`font-bold ${accent}`}>On air now:</span> {current.show}, with {current.host}</p>
            ) : day && !aired && !live && loop.length > 0 ? (
              <p className={`mt-5 text-base [text-wrap:pretty] ${sub}`} data-testid="radio-back"><span className={`font-bold ${accent}`}>Back {dayLabel(day.startAtUtc)}</span> at {hm(day.startAtUtc)} ET. Station music plays until then.</p>
            ) : day && !aired ? (
              <p className={`mt-5 text-base ${sub}`} data-testid="radio-next"><span className={`font-bold ${accent}`}>{live ? "On air now" : "Next on air"}:</span> {live ? "MilitaryVoices Radio" : `${dayLabel(day.startAtUtc)} at ${hm(day.startAtUtc)} ET`}</p>
            ) : null}
            {live && upNext && (
              <p className={`mt-1.5 text-base ${sub}`} data-testid="radio-up-next"><span className={`font-bold ${accent}`}>Up next:</span> {upNext.show}{upNext.host && upNext.host !== upNext.show ? `, with ${upNext.host}` : ""} at {hm(upNext.startAtUtc)} ET</p>
            )}
            <ShareStation showId={shared} />
            {(data?.youtube || data?.liveone) && (
              <p className="mt-4 flex flex-wrap items-center gap-2 text-sm">
                <span className={sub}>Also live on</span>
                {data?.youtube && <a href={data.youtube} target="_blank" rel="noreferrer" className={`rounded-full px-3 py-1 font-semibold ${ghost}`}>YouTube</a>}
                {data?.liveone && <a href={data.liveone} target="_blank" rel="noreferrer" className={`rounded-full px-3 py-1 font-semibold ${ghost}`}>LiveOne</a>}
              </p>
            )}
          </div>
          {live ? <Player /> : day && !aired && loop.length > 0 ? <LoopPlayer tracks={loop} night={night} /> : aired && day ? (
            // The last day has aired and nothing's scheduled yet (Andrew, 24 Nov: "let's put 'aired on' and maybe put an image
            // there"): the faces of the shows that were on, from their own sign-up photos. Never generated people.
            <div className={`flex aspect-video w-full flex-col items-center justify-center rounded-2xl p-6 text-center sm:p-8 ${panel}`} data-testid="radio-aired">
              {faces.length > 0 ? (
                <div className="flex -space-x-3" aria-hidden>
                  {faces.map((f) => <img key={f} src={f} alt="" className="h-14 w-14 rounded-full object-cover ring-4 ring-[#f2f4f7] dark:ring-[#071a5e] sm:h-[72px] sm:w-[72px]" />)}
                </div>
              ) : <RadioIcon className={`h-10 w-10 ${accent}`} />}
              <p className="mt-5 text-2xl font-black sm:text-3xl">Aired on {dayLabel(day.startAtUtc)}</p>
              {shows > 0 && <p className={`mt-1 ${sub}`}>{shows} shows on the air</p>}
            </div>
          ) : (
            <div className={`flex aspect-video w-full flex-col items-center justify-center rounded-2xl p-8 text-center ${panel}`} data-testid="radio-off-air">
              <RadioIcon className={`h-10 w-10 ${accent}`} />
              <p className="mt-4 text-2xl font-black">{day ? `On air ${dayLabel(day.startAtUtc)}` : "Coming soon"}</p>
              {day && <p className={`mt-1 ${sub}`}>From {hm(day.startAtUtc)} ET. The player starts here when the station's on.</p>}
            </div>
          )}
        </div>
      </section>

      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        {sharedShow && (
          <div className="mb-6 flex items-center gap-4 rounded-2xl border-2 border-[#F0A71F] bg-[#fff7e6] p-4 dark:bg-[#F0A71F]/10" data-testid="radio-shared">
            {sharedShow.photo && <img src={sharedShow.photo} alt="" className="h-14 w-14 shrink-0 rounded-full object-cover" />}
            <p className="text-sm"><span className="block text-base font-bold">{sharedShow.show}</span>with {sharedShow.host} · live {dayLabel(sharedShow.startAtUtc)} at {hm(sharedShow.startAtUtc)} ET. Tune in right here.</p>
          </div>
        )}
        {ahead ? <WeekLineup days={dx!.days} now={now} /> : <>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">{day ? (live ? "Today's lineup" : `Lineup · ${dayLabel(day.startAtUtc)}`) : "Lineup"}</h2>
            <p className="text-sm text-muted-foreground">All times Eastern. Live shows and recorded episodes, with the station's intro and outro around them. Open time plays encores.</p>
          </div>
          {/* Grayed out between Radio weeks (Andrew, 24 Nov: "'podcaster, book your slot.' You can just gray that out"). */}
          {aired || !day ? (
            <span role="link" aria-disabled="true" title="Booking opens when the next Radio week is set" className="inline-flex h-10 cursor-not-allowed items-center rounded-full bg-muted px-5 text-sm font-bold text-muted-foreground" data-testid="radio-book">Podcasters: book your slot</span>
          ) : (
            <a href="/radio/book" className="inline-flex h-10 items-center rounded-full bg-[#F0A71F] px-5 text-sm font-bold text-[#1a1200] hover:bg-[#f5b94a]" data-testid="radio-book">Podcasters: book your slot</a>
          )}
        </div>
        {rows.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-dashed border-border p-8 text-center text-muted-foreground">The lineup is filling up. Check back soon, or book a slot for your own show.</p>
        ) : (
          <ul className="mt-4 divide-y divide-border rounded-2xl border border-border bg-card">
            {rows.map((r) => {
              if (r.kind === "open") {
                const o = r.o;
                const past = Date.parse(o.endAtUtc) <= now;
                const isNow = live && now >= Date.parse(o.startAtUtc) && !past;
                // An encore is named only once it's playing (or has played): ahead of time an open half hour reads as
                // open, so nobody looks booked who isn't (Andrew via PM, 1 Dec: "on the /radio it is showing podcasters").
                const encore = isNow || past ? o.encore : null;
                return (
                  <li key={`o${o.slotIndex}`} className={`flex items-center gap-4 p-4 ${isNow ? "bg-[#ED1C24]/5" : ""} ${past ? "opacity-60" : ""}`} data-testid={`radio-open-${o.slotIndex}`}>
                    <span className="w-24 shrink-0 text-sm font-bold tabular-nums">{hm(o.startAtUtc)}</span>
                    {encore?.photo ? <img src={encore.photo} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" /> : <span className="h-11 w-11 shrink-0 rounded-full bg-muted" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{encore ? encore.show : "Open time"}</span>
                      <span className="block truncate text-sm text-muted-foreground">{encore ? `Encore${encore.host && encore.host !== encore.show ? ` · ${encore.host}` : ""}${past ? "" : " · This spot is open"}` : "This spot is open"}</span>
                    </span>
                    {isNow && <span className="rounded-full bg-[#ED1C24] px-2.5 py-1 text-xs font-bold text-white">On air</span>}
                    {!past && <a href={`/radio/book?claim=${o.eventId}.${o.slotIndex}`} className="shrink-0 rounded-full border-2 border-[#F0A71F] px-4 py-1.5 text-sm font-bold text-foreground hover:bg-[#F0A71F] hover:text-[#1a1200]" data-testid={`radio-claim-${o.slotIndex}`}>Claim this spot</a>}
                  </li>
                );
              }
              const b = r.b;
              const isNow = current?.id === b.id && live;
              const past = Date.parse(b.endAtUtc) <= now;
              return (
                <li key={b.id} className={`flex items-center gap-4 p-4 ${isNow ? "bg-[#ED1C24]/5" : ""} ${b.id === shared ? "ring-2 ring-inset ring-[#F0A71F]" : ""} ${past ? "opacity-60" : ""}`} data-testid={`radio-slot-${b.id}`}>
                  <span className="w-24 shrink-0 text-sm font-bold tabular-nums">{hm(b.startAtUtc)}</span>
                  {b.photo ? <img src={b.photo} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" /> : <span className="h-11 w-11 shrink-0 rounded-full bg-muted" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{b.show}</span>
                    <span className="block truncate text-sm text-muted-foreground">with {b.host}{b.about ? ` · ${b.about}` : ""}</span>
                  </span>
                  {isNow && <span className="rounded-full bg-[#ED1C24] px-2.5 py-1 text-xs font-bold text-white">On air</span>}
                </li>
              );
            })}
          </ul>
        )}
        </>}
        <MusicCredit music={data?.music} />
      </main>
      <SiteFooter />
    </div>
  );
}
