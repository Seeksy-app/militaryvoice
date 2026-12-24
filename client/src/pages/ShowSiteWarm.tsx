import { useEffect, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, Link2, Loader2, Pause, Play, Rss } from "lucide-react";
import { BrandMark, type Brand } from "@/components/BrandMark";
import { onColor, standOut } from "@shared/bio";
import type { SiteEpisode, SiteEpisodeFull, SitePublic } from "@shared/site";
import { hms, usePlayer } from "@/lib/sitePlayer";
import { GuestForm, PreviewBar } from "@/pages/ShowSite";
import { FitPicture } from "@/components/FitPicture";
import { heroPlace } from "@shared/pictureFit";

/**
 * Template 2, "Warm" (21 Dec 2026, from Andrew's The Next Watch mockup): cream paper, serif headlines, one bold accent
 * that comes from the host's brand colors, a hero with Play latest episode, a player that follows you from page to
 * page, latest episodes as cards, About, Listen, and "Powered by Military Voices" (paid plans can turn that off).
 * Everything it shows comes from the host's published settings (d.site); episodes come from their show as before.
 */

const SERIF = '"Newsreader", "Iowan Old Style", "Palatino Linotype", Georgia, serif';
const SANS = '"General Sans", "Inter", system-ui, sans-serif';
export const mins = (sec: number) => (sec >= 60 ? `${Math.round(sec / 60)} min` : sec ? `${sec} sec` : "");
export const dateOf = (iso: string) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : ""; };
export const firstSentences = (t: string, n: number) => {
  const flat = t.replace(/\s+/g, " ").trim();
  if (flat.length <= n) return flat;
  const cut = flat.slice(0, n);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > n * 0.4 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "") + "…";
};
/** The brand mark for a listen link, picked from its address; none when we have no official mark (just the words). */
export function markFor(url: string): ReactNode {
  const brand: Brand | null = /podcasts\.apple\.com/i.test(url) ? "apple-podcasts" : /spotify\.com/i.test(url) ? "spotify" : /music\.youtube\.com/i.test(url) ? "youtube-music" : /youtube\.com|youtu\.be/i.test(url) ? "youtube" : null;
  if (brand) return <BrandMark brand={brand} className="h-4 w-4" />;
  if (/rss|feed/i.test(url)) return <Rss className="h-4 w-4" />;
  return <Link2 className="h-4 w-4" />;
}

type Look = { accent: string; ink: string; sand: string; paper: string; link: string; line: string };
function lookOf(d: SitePublic): Look {
  const c = d.site.colors;
  return { accent: c.accent, ink: c.ink, sand: c.sand, paper: c.paper, link: standOut(c.accent, c.paper, false), line: `${c.ink}1f` };
}

function useSerifFont() {
  useEffect(() => {
    if (document.getElementById("warm-site-font")) return;
    const l = document.createElement("link");
    l.id = "warm-site-font"; l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,500;6..72,700;6..72,800&display=swap";
    document.head.appendChild(l);
  }, []);
}

// ---- the frame: header, player bar, footer -----------------------------------------------
function Frame({ d, qs, L, children }: { d: SitePublic; qs: string; L: Look; children: ReactNode }) {
  useSerifFont();
  const base = `/${d.handle}/show${qs}`;
  const s = d.site;
  const art = s.logoUrl || d.show?.artworkUrl || d.avatarUrl;
  const name = s.showName || d.show?.title || d.name;
  const p = usePlayer();
  const playing = p.track ? d.episodes.find((e) => e.slug === p.track!.slug) : undefined;
  const pct = p.dur ? (p.at / p.dur) * 100 : 0;
  return (
    <div className={`min-h-screen ${p.track ? "pb-44 sm:pb-28" : "pb-24 sm:pb-10"}`} style={{ background: L.paper, color: L.ink, fontFamily: SERIF }} data-testid="warm-site">
      {s.preview && <PreviewBar note={s.previewNote} />}
      <header className="mx-auto flex max-w-6xl items-center gap-4 px-5 py-4 sm:px-8">
        <Link href={base} className="flex min-w-0 items-center gap-3">
          {art && <FitPicture logo src={art} className="h-10 w-10 shrink-0 rounded-md" />}
          <span className="truncate text-xl font-bold tracking-tight sm:text-2xl" style={{ color: L.ink }}>{name}</span>
        </Link>
        <nav className="ml-auto flex items-center gap-5 text-[15px]" aria-label="Site" style={{ fontFamily: SANS }}>
          <Link href={base} className="hidden hover:underline sm:inline" style={{ color: L.ink }}>Episodes</Link>
          <Link href={base} className="hidden hover:underline sm:inline" style={{ color: L.ink }}>About</Link>
          <Link href={base} className="rounded-md border px-4 py-1.5 font-semibold hover:opacity-80" style={{ borderColor: L.link, color: L.link }}>Subscribe</Link>
        </nav>
      </header>
      <div className="mx-auto max-w-6xl px-5 sm:px-8"><div className="h-px" style={{ background: L.line }} /></div>
      {children}
      <footer className="mx-auto mt-16 max-w-6xl px-5 sm:px-8">
        <div className="h-px" style={{ background: L.line }} />
        <p className="py-6 text-center text-[15px]" style={{ color: L.ink }}>
          {s.poweredBy ? <>Powered by <a href="https://www.militaryvoices.io/host" className="underline underline-offset-2">Military Voices</a></> : <>© {new Date().getFullYear()} {name}</>}
        </p>
      </footer>
      {p.track && (
        <div className="fixed inset-x-0 bottom-[76px] z-40 px-3 sm:bottom-0 sm:pb-3" data-testid="site-player">
          <div className="mx-auto flex max-w-5xl items-center gap-3 rounded-2xl py-3 pl-4 pr-4 shadow-lg ring-1 sm:pr-44 min-[1376px]:pr-4" style={{ background: L.sand, color: L.ink, ['--tw-ring-color' as string]: L.line }}>
            <button type="button" onClick={p.toggle} aria-label={p.playing ? "Pause" : "Play"} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full" style={{ background: L.accent, color: onColor(L.accent) }}>
              {p.playing ? <Pause className="h-5 w-5 fill-current" /> : <Play className="ml-0.5 h-5 w-5 fill-current" />}
            </button>
            <Link href={`/${d.handle}/show/${p.track.slug}${qs}`} className="min-w-0 flex-1 truncate text-[17px] font-bold sm:flex-none sm:basis-1/4" style={{ color: L.ink }}>{p.track.title}</Link>
            <div className="hidden min-w-0 flex-1 items-center gap-3 text-[13px] tabular-nums sm:flex" style={{ fontFamily: SANS }}>
              <span>{hms(p.at)}</span>
              <input type="range" min={0} max={p.dur || 0} step={1} value={p.at} onChange={(e) => p.seek(Number(e.target.value))} aria-label="Seek" className="h-1.5 flex-1 cursor-pointer" style={{ accentColor: L.accent, background: `linear-gradient(to right, ${L.accent} ${pct}%, ${L.ink}26 ${pct}%)` }} />
              <span>{hms(p.dur)}</span>
            </div>
            {playing?.hasTranscript && <Link href={`/${d.handle}/show/${p.track.slug}${qs}#transcript`} className="shrink-0 text-[15px] font-semibold underline underline-offset-4" style={{ color: L.ink, textDecorationColor: L.link }}>Transcript</Link>}
          </div>
        </div>
      )}
    </div>
  );
}

function CirclePlay({ ep, L, size = 36 }: { ep: SiteEpisode; L: Look; size?: number }) {
  const p = usePlayer();
  const mine = p.track?.audio === ep.audio;
  const on = mine && p.playing;
  return (
    <button type="button" onClick={() => (mine ? p.toggle() : p.play({ slug: ep.slug, title: ep.title, audio: ep.audio, artworkUrl: ep.artworkUrl }))} aria-label={on ? `Pause ${ep.title}` : `Play ${ep.title}`} className="flex shrink-0 items-center justify-center rounded-full border-2" style={{ width: size, height: size, borderColor: L.link, color: L.link }} data-testid={`play-${ep.key}`}>
      {on ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
    </button>
  );
}

const H2 = ({ id, children, L }: { id?: string; children: ReactNode; L: Look }) => <h2 id={id} className="scroll-mt-8 text-balance text-3xl font-extrabold tracking-tight sm:text-4xl" style={{ color: L.ink }}>{children}</h2>;

// ---- home -------------------------------------------------------------------------------
export function WarmHome({ d, qs }: { d: SitePublic; qs: string }) {
  const s = d.site;
  const L = lookOf(d);
  const p = usePlayer();
  const [shown, setShown] = useState(6);
  const name = s.showName || d.show?.title || d.name;
  const art = d.show?.artworkUrl || d.avatarUrl;
  const hero = s.heroUrl || d.heroUrl || art;
  const latest = d.episodes[0];
  const latestOn = !!latest && p.track?.audio === latest.audio && p.playing;
  const sub = firstSentences(s.about || d.show?.description || d.bio || "", 190);
  const playLatest = () => { if (!latest) return; if (p.track?.audio === latest.audio) p.toggle(); else p.play({ slug: latest.slug, title: latest.title, audio: latest.audio, artworkUrl: latest.artworkUrl }); };
  return (
    <Frame d={d} qs={qs} L={L}>
      <main>
        {/* hero */}
        <section className="mx-auto grid max-w-6xl items-center gap-8 px-5 pb-10 pt-8 sm:px-8 md:grid-cols-2 md:gap-12 md:pt-12" data-testid="site-hero">
          <div className="min-w-0">
            <h1 className="text-balance text-[2.6rem] font-extrabold leading-[1.05] tracking-tight sm:text-6xl" style={{ color: L.ink }}>{s.headline || name}</h1>
            {sub && <p className="mt-5 max-w-xl text-pretty text-xl leading-relaxed sm:text-[1.35rem]" style={{ color: L.ink }}>{sub}</p>}
            <div className="mt-7 flex flex-wrap items-center gap-x-7 gap-y-3" style={{ fontFamily: SERIF }}>
              {latest && (
                <button type="button" onClick={playLatest} className="inline-flex h-12 items-center gap-2.5 rounded-md px-6 text-lg font-semibold shadow-sm hover:opacity-90" style={{ background: L.accent, color: onColor(L.accent) }} data-testid="site-play-latest">
                  {latestOn ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}
                  {latestOn ? "Pause" : "Play latest episode"}
                </button>
              )}
              {s.sections.latest && d.episodes.length > 0 && <a href="#episodes" className="text-lg font-semibold underline underline-offset-[6px] decoration-2" style={{ color: L.ink, textDecorationColor: L.link }}>Browse episodes</a>}
            </div>
          </div>
          {hero && <FitPicture src={hero} alt={name} place={heroPlace(s, hero)} className="aspect-[4/3] w-full rounded-md shadow-sm" />}
        </section>

        {/* latest episodes */}
        {s.sections.latest && (
          <section className="mx-auto max-w-6xl px-5 pt-8 sm:px-8">
            <H2 id="episodes" L={L}>Latest episodes</H2>
            {d.episodes.length === 0 ? (
              <p className="mt-4 text-lg" style={{ color: L.ink }}>Episodes will show here as soon as they're out.</p>
            ) : (
              <ul className="mt-6 grid gap-4 md:grid-cols-2">
                {d.episodes.slice(0, shown).map((e) => (
                  <li key={e.key} className="flex items-center gap-4 rounded-xl border p-4" style={{ borderColor: L.line }}>
                    {(e.artworkUrl || art) && <FitPicture lazy src={e.artworkUrl || art} className="h-24 w-24 shrink-0 rounded-md sm:h-28 sm:w-32" />}
                    <div className="min-w-0 flex-1">
                      <Link href={`/${d.handle}/show/${e.slug}${qs}`} className="block text-balance text-xl font-bold leading-snug hover:underline" style={{ color: L.ink }}>{e.title}</Link>
                      <p className="mt-1 text-[13px]" style={{ color: `${L.ink}b3`, fontFamily: SANS }}>{[e.episodeNumber ? `Episode ${e.episodeNumber}` : "", dateOf(e.publishedAt), mins(e.durationSec)].filter(Boolean).join(" · ")}</p>
                      <div className="mt-2 flex items-center gap-2.5">
                        <CirclePlay ep={e} L={L} size={32} />
                        <span className="text-[16px] font-medium" style={{ color: L.link }}>Listen to episode</span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {d.episodes.length > shown && (
              <button type="button" onClick={() => setShown((n) => n + 12)} className="mt-6 inline-flex items-center gap-1.5 rounded-md border px-5 py-2.5 text-[16px] font-semibold hover:opacity-80" style={{ borderColor: L.link, color: L.link }}>
                More episodes <ChevronDown className="h-4 w-4" />
              </button>
            )}
          </section>
        )}

        {/* about */}
        {(s.about || d.bio) && (
          <section className="mx-auto mt-16 grid max-w-6xl gap-6 px-5 sm:px-8 md:grid-cols-[1fr_2fr] md:gap-12">
            <H2 id="about" L={L}>About the show</H2>
            <div className="min-w-0">
              <p className="whitespace-pre-line text-pretty text-xl leading-relaxed" style={{ color: L.ink }}>{s.about || d.bio}</p>
              {(d.name || d.avatarUrl) && (
                <div className="mt-6 flex items-center gap-3">
                  {d.avatarUrl && <FitPicture src={d.avatarUrl} className="h-12 w-12 rounded-full" />}
                  <div className="text-[16px]">
                    {d.name && <p className="font-bold" style={{ color: L.ink }}>Hosted by {d.name}</p>}
                    <a href={`/${d.handle}`} className="underline underline-offset-4" style={{ color: L.link }}>All my links</a>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* listen */}
        {s.listen.length > 0 && (
          <section className="mx-auto mt-16 max-w-6xl px-5 sm:px-8">
            <H2 id="listen" L={L}>Listen anywhere</H2>
            <div className="mt-5 flex flex-wrap gap-3" style={{ fontFamily: SANS }}>
              {s.listen.map((l) => (
                <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2 rounded-md border px-4 text-[15px] font-semibold hover:opacity-80" style={{ borderColor: L.link, color: L.link }}>{markFor(l.url)}{l.label}</a>
              ))}
            </div>
          </section>
        )}

        {/* newsletter */}
        {s.sections.newsletter && s.subscribeUrl && (
          <section className="mx-auto mt-16 max-w-6xl px-5 sm:px-8">
            <div className="rounded-2xl p-6 sm:p-8" style={{ background: L.sand }}>
              <H2 L={L}>Get new episodes by email</H2>
              <p className="mt-2 max-w-xl text-pretty text-lg" style={{ color: L.ink }}>One short note when a new episode is out. Leave any time.</p>
              <Signup url={s.subscribeUrl} L={L} preview={s.preview} />
            </div>
          </section>
        )}

        {/* be a guest */}
        {s.sections.guests && (
          <section className="mx-auto mt-16 max-w-6xl px-5 sm:px-8">
            <H2 id="guest" L={L}>Be a guest</H2>
            <p className="mt-2 max-w-2xl text-pretty text-lg" style={{ color: L.ink }}>Have a story this audience should hear? Tell us a little about you and what you'd talk about, and you'll hear back by email.</p>
            <div style={{ fontFamily: SANS }}><GuestForm handle={d.handle} accent={L.link} /></div>
          </section>
        )}

        {/* sponsors */}
        {s.sections.sponsors && d.brandsOn && (
          <section className="mx-auto mt-16 max-w-6xl px-5 sm:px-8">
            <div className="flex flex-col gap-4 rounded-2xl p-6 sm:flex-row sm:items-center sm:p-8" style={{ background: L.sand }}>
              <p className="flex-1 text-pretty text-xl" style={{ color: L.ink }}>Reach the military and veteran community through a voice they trust. See the audience, the numbers and the ways to work together.</p>
              <a href={`/${d.handle}/brands`} className="inline-flex shrink-0 items-center gap-2 rounded-md px-5 py-2.5 text-[16px] font-semibold" style={{ background: L.accent, color: onColor(L.accent), fontFamily: SANS }}>See the media kit <ArrowRight className="h-4 w-4" /></a>
            </div>
          </section>
        )}
      </main>
    </Frame>
  );
}

function Signup({ url, L, preview }: { url: string; L: Look; preview: boolean }) {
  const [f, setF] = useState({ email: "", website: "" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  if (done) return <p className="mt-5 flex items-center gap-2 text-lg font-semibold" style={{ color: L.ink }}><CheckCircle2 className="h-5 w-5" style={{ color: L.link }} /> You're on the list. Thank you!</p>;
  return (
    <form
      className="mt-5 flex max-w-xl flex-col gap-3 sm:flex-row"
      style={{ fontFamily: SANS }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (preview) { setErr("This is a preview, so sign-ups are off here."); return; }
        setBusy(true); setErr("");
        try {
          const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(f) });
          if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { message?: string }).message || "That didn't go through. Try again.");
          setDone(true);
        } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
      }}
    >
      <input required type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="Your email" autoComplete="email" inputMode="email" aria-label="Your email" className="h-12 min-w-0 rounded-md border bg-white sm:flex-1 px-4 text-[16px] outline-none focus:ring-2" style={{ borderColor: L.line, color: L.ink }} />
      <input value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />
      <button type="submit" disabled={busy} className="inline-flex h-12 items-center justify-center gap-2 rounded-md px-6 text-[16px] font-semibold disabled:opacity-60" style={{ background: L.accent, color: onColor(L.accent) }}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Sign up
      </button>
      {err && <p className="text-sm font-semibold text-red-700 sm:basis-full">{err}</p>}
    </form>
  );
}

// ---- one episode ------------------------------------------------------------------------
export function WarmEpisode({ e, d, qs }: { e: SiteEpisodeFull; d: SitePublic; qs: string }) {
  const L = lookOf(d);
  const p = usePlayer();
  const [full, setFull] = useState(false);
  const name = d.site.showName || d.show?.title || d.name;
  const mine = p.track?.audio === e.audio;
  const lines = e.transcript ?? [];
  const jump = (sec: number) => p.play({ slug: e.slug, title: e.title, audio: e.audio, artworkUrl: e.artworkUrl }, sec);
  useEffect(() => { if (window.location.hash === "#transcript") document.getElementById("transcript")?.scrollIntoView(); }, [e.key]);
  return (
    <Frame d={d} qs={qs} L={L}>
      <main className="mx-auto max-w-3xl px-5 pt-8 sm:px-8">
        <Link href={`/${d.handle}/show${qs}`} className="inline-flex items-center gap-1.5 text-[16px] font-semibold hover:underline" style={{ color: L.link }}><ArrowLeft className="h-4 w-4" /> All episodes</Link>
        <div className="mt-6 flex flex-col gap-6 sm:flex-row sm:items-start">
          {e.artworkUrl && <FitPicture src={e.artworkUrl} className="h-40 w-40 shrink-0 rounded-md shadow-sm" />}
          <div className="min-w-0">
            <p className="text-[15px] font-semibold uppercase tracking-[0.12em]" style={{ color: L.link, fontFamily: SANS }}>{[e.season ? `Season ${e.season}` : "", e.episodeNumber ? `Episode ${e.episodeNumber}` : ""].filter(Boolean).join(" · ") || name}</p>
            <h1 className="mt-1.5 text-balance text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl" style={{ color: L.ink }}>{e.title}</h1>
            <p className="mt-2 text-[15px]" style={{ color: `${L.ink}b3`, fontFamily: SANS }}>{[dateOf(e.publishedAt), mins(e.durationSec)].filter(Boolean).join(" · ")}</p>
            <div className="mt-5 flex items-center gap-3">
              <CirclePlay ep={e} L={L} size={52} />
              <span className="text-lg font-semibold" style={{ color: L.ink }}>{mine && p.playing ? "Playing" : mine ? "Paused" : "Play episode"}</span>
            </div>
          </div>
        </div>

        {e.notes && (
          <section className="mt-10">
            <h2 className="text-2xl font-bold" style={{ color: L.ink }}>Show notes</h2>
            <div className="mt-3 whitespace-pre-line text-pretty text-lg leading-relaxed" style={{ color: L.ink }}>{e.notes}</div>
          </section>
        )}

        {lines.length > 0 && (
          <section id="transcript" className="mt-10 scroll-mt-8">
            <h2 className="text-2xl font-bold" style={{ color: L.ink }}>Transcript</h2>
            <p className="mt-1 text-sm" style={{ color: `${L.ink}b3`, fontFamily: SANS }}>Tap a time to listen from there. Made automatically, so a few words may be off.</p>
            <ol className="mt-4 space-y-3">
              {(full ? lines : lines.slice(0, 18)).map((l, i) => (
                <li key={i} className="grid grid-cols-[56px_1fr] gap-3 text-[17px] leading-relaxed">
                  <button type="button" onClick={() => jump(l.at)} className="h-fit rounded-md px-1.5 py-0.5 text-left text-sm font-semibold tabular-nums hover:opacity-70" style={{ color: L.link, fontFamily: SANS }}>{hms(l.at)}</button>
                  <p style={{ color: L.ink }}>{l.who && <span className="mr-1.5 font-bold">{l.who}:</span>}{l.text}</p>
                </li>
              ))}
            </ol>
            {lines.length > 18 && !full && (
              <button type="button" onClick={() => setFull(true)} className="mt-4 inline-flex items-center gap-1.5 rounded-md border px-4 py-2 text-[15px] font-semibold hover:opacity-80" style={{ borderColor: L.link, color: L.link, fontFamily: SANS }}>Read the whole transcript <ChevronDown className="h-4 w-4" /></button>
            )}
          </section>
        )}

        <nav className="mt-12 grid gap-3 border-t pt-6 sm:grid-cols-2" style={{ borderColor: L.line }} aria-label="More episodes">
          {e.newer ? <Link href={`/${d.handle}/show/${e.newer.slug}${qs}`} className="rounded-xl p-4 hover:opacity-80" style={{ background: L.sand }}><span className="text-sm font-semibold" style={{ color: `${L.ink}b3`, fontFamily: SANS }}>← Newer</span><span className="mt-1 line-clamp-2 block text-balance text-lg font-bold" style={{ color: L.ink }}>{e.newer.title}</span></Link> : <span />}
          {e.older && <Link href={`/${d.handle}/show/${e.older.slug}${qs}`} className="rounded-xl p-4 text-right hover:opacity-80" style={{ background: L.sand }}><span className="text-sm font-semibold" style={{ color: `${L.ink}b3`, fontFamily: SANS }}>Older →</span><span className="mt-1 line-clamp-2 block text-balance text-lg font-bold" style={{ color: L.ink }}>{e.older.title}</span></Link>}
        </nav>
      </main>
    </Frame>
  );
}
