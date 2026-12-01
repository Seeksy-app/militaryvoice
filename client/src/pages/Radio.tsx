import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { NavBar } from "@/components/NavBar";
import { SiteFooter } from "@/components/SiteFooter";
import { Check, Link2, Radio as RadioIcon, Share2 } from "lucide-react";

// MilitaryVoices Radio for listeners: tune in. The live player (the same
// picture and sound the broadcast sends out, /dx/program?listen=1), what's on
// now and next, where else to watch, and the way in for podcasters
// (/radio/book). Server: /api/radio in server/booth.ts.

type Booking = { id: number; show: string; host: string; photo: string; about: string; startAtUtc: string; endAtUtc: string };
type Track = { title: string; artist: string; page: string; licence: string; credit: string };
type Radio = { day: { eventId: number; name: string; startAtUtc: string; endAtUtc: string } | null; onAir: boolean; youtube: string; liveone: string; bookings: Booking[]; open?: OpenSlot[]; music?: Track[] };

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
      <button type="button" onClick={() => copy(url, "link")} className="inline-flex h-11 items-center gap-2 rounded-full bg-white/10 px-4 text-sm font-semibold hover:bg-white/20">
        {done === "link" ? <><Check className="h-4 w-4" /> Link copied</> : <><Link2 className="h-4 w-4" /> Copy link</>}
      </button>
      <details className="w-full text-sm text-white/80">
        <summary className="cursor-pointer font-semibold text-white/90">Put it on your phone, or on your website</summary>
        <div className="mt-3 space-y-3 rounded-xl bg-white/[0.07] p-4">
          <p><span className="font-bold text-white">On your phone:</span> on an iPhone, tap Share, then Add to Home Screen. On Android, open the menu, then Add to Home screen. You get a Radio icon that opens right to the station.</p>
          <div>
            <p className="font-bold text-white">On your website:</p>
            <p className="mt-1">Paste this where the player should go.</p>
            <code className="mt-2 block break-all rounded-lg bg-black/40 p-3 text-xs">{snippet}</code>
            <button type="button" onClick={() => copy(snippet, "embed")} className="mt-2 inline-flex h-9 items-center gap-2 rounded-full bg-white/10 px-4 text-xs font-semibold hover:bg-white/20">
              {done === "embed" ? <><Check className="h-3.5 w-3.5" /> Copied</> : "Copy the code"}
            </button>
          </div>
        </div>
      </details>
    </div>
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

  return (
    <div className="min-h-screen bg-background">
      <NavBar />
      <section className="relative overflow-hidden bg-[#000741] text-white" style={{ background: "radial-gradient(ellipse 70% 120% at 82% 50%, #0d3a8a 0%, #05175a 40%, #000741 75%)" }}>
        <div className="relative mx-auto grid max-w-6xl items-center gap-8 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <p className="flex items-center gap-3 text-sm font-extrabold uppercase tracking-[0.2em]"><img src="/logo-wave.png" alt="" className="h-6 w-auto" /> MilitaryVoices</p>
            <h1 className="mt-4 text-5xl font-black leading-[0.95] tracking-[-0.03em] sm:text-7xl">MilitaryVoices <span className="text-[#F0A71F]">Radio</span></h1>
            <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-[#ED1C24] px-3.5 py-1 text-xs font-black uppercase tracking-[0.18em]"><span className="h-2 w-2 rounded-full bg-white" /> Live From Anywhere</p>
            <p className="mt-5 max-w-lg text-xl font-bold leading-snug [text-wrap:pretty]">The live station for military and veteran voices, weekdays 7 am – 10 pm ET.</p>
            {live && current ? (
              <p className="mt-5 text-base text-white/85" data-testid="radio-now"><span className="font-bold text-[#F0A71F]">On air now:</span> {current.show}, with {current.host}</p>
            ) : day && !aired ? (
              <p className="mt-5 text-base text-white/85" data-testid="radio-next"><span className="font-bold text-[#F0A71F]">{live ? "On air now" : "Next on air"}:</span> {live ? "Live From Anywhere" : `${dayLabel(day.startAtUtc)} at ${hm(day.startAtUtc)} ET`}</p>
            ) : null}
            {live && upNext && (
              <p className="mt-1.5 text-base text-white/85" data-testid="radio-up-next"><span className="font-bold text-[#F0A71F]">Up next:</span> {upNext.show}{upNext.host && upNext.host !== upNext.show ? `, with ${upNext.host}` : ""} at {hm(upNext.startAtUtc)} ET</p>
            )}
            <ShareStation showId={shared} />
            {(data?.youtube || data?.liveone) && (
              <p className="mt-4 flex flex-wrap items-center gap-2 text-sm">
                <span className="text-white/70">Also live on</span>
                {data?.youtube && <a href={data.youtube} target="_blank" rel="noreferrer" className="rounded-full bg-white/10 px-3 py-1 font-semibold hover:bg-white/20">YouTube</a>}
                {data?.liveone && <a href={data.liveone} target="_blank" rel="noreferrer" className="rounded-full bg-white/10 px-3 py-1 font-semibold hover:bg-white/20">LiveOne</a>}
              </p>
            )}
          </div>
          {live ? <Player /> : aired && day ? (
            // The last day has aired and nothing's scheduled yet (Andrew, 24 Nov: "let's put 'aired on' and maybe put an image
            // there"): the faces of the shows that were on, from their own sign-up photos. Never generated people.
            <div className="flex aspect-video w-full flex-col items-center justify-center rounded-2xl bg-white/[0.06] p-6 text-center ring-1 ring-white/10 sm:p-8" data-testid="radio-aired">
              {faces.length > 0 ? (
                <div className="flex -space-x-3" aria-hidden>
                  {faces.map((f) => <img key={f} src={f} alt="" className="h-14 w-14 rounded-full object-cover ring-4 ring-[#071a5e] sm:h-[72px] sm:w-[72px]" />)}
                </div>
              ) : <RadioIcon className="h-10 w-10 text-[#F0A71F]" />}
              <p className="mt-5 text-2xl font-black sm:text-3xl">Aired on {dayLabel(day.startAtUtc)}</p>
              {shows > 0 && <p className="mt-1 text-white/75">{shows} shows on the air</p>}
            </div>
          ) : (
            <div className="flex aspect-video w-full flex-col items-center justify-center rounded-2xl bg-white/[0.06] p-8 text-center ring-1 ring-white/10" data-testid="radio-off-air">
              <RadioIcon className="h-10 w-10 text-[#F0A71F]" />
              <p className="mt-4 text-2xl font-black">{day ? `On air ${dayLabel(day.startAtUtc)}` : "Coming soon"}</p>
              {day && <p className="mt-1 text-white/75">From {hm(day.startAtUtc)} ET. The player starts here when the station's on.</p>}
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
        <MusicCredit music={data?.music} />
      </main>
      <SiteFooter />
    </div>
  );
}
