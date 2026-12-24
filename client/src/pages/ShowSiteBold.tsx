import { useEffect, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, Loader2, Pause, Play } from "lucide-react";
import type { SiteEpisode, SiteEpisodeFull, SitePublic } from "@shared/site";
import { hms, usePlayer } from "@/lib/sitePlayer";
import { GuestForm, PreviewBar } from "@/pages/ShowSite";
import { dateOf, firstSentences, markFor, mins } from "@/pages/ShowSiteWarm";
import { FitPicture } from "@/components/FitPicture";
import { heroPlace } from "@shared/pictureFit";

/**
 * Template 3, "Bold" (21 Dec 2026): a near-black page, heavy uppercase headlines, the host's cover art large and square,
 * episodes as a numbered list, and a light player bar. Same sections and the same player as Warm; only the look differs.
 * The host's four colors are bent to fit a dark page: the page is their ink pushed to near-black, the text is their
 * paper, and their accent is lightened until it reads (4.5:1) on that dark page.
 */

const SANS = '"Archivo", "Helvetica Neue", Arial, sans-serif';

// ---- colors ----------------------------------------------------------------------------
const rgb = (h: string): [number, number, number] => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hex = (r: number, g: number, b: number) => `#${((1 << 24) | (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)).toString(16).slice(1)}`;
const mix = (a: string, b: string, t: number) => { const [x, y] = [rgb(a), rgb(b)]; return hex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t); };
const lum = (h: string) => { const [r, g, b] = rgb(h).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

type Look = { bg: string; fg: string; dim: string; panel: string; line: string; accent: string; onAccent: string };
export function boldLook(c: { accent: string; ink: string; paper: string }): Look {
  let bg = mix(c.ink, "#000000", 0.6);
  if (lum(bg) > 0.06) bg = "#0c0e13";
  const fg = lum(c.paper) > 0.6 ? c.paper : "#f4f1ea";
  let accent = c.accent;
  for (let i = 0; i < 12 && ratio(accent, bg) < 4.5; i++) accent = mix(accent, "#ffffff", 0.15);
  return { bg, fg, dim: mix(fg, bg, 0.35), panel: mix(bg, "#ffffff", 0.07), line: mix(bg, fg, 0.18), accent, onAccent: lum(accent) > 0.4 ? "#0c0e13" : "#ffffff" };
}

function useFont() {
  useEffect(() => {
    if (document.getElementById("bold-site-font")) return;
    const l = document.createElement("link");
    l.id = "bold-site-font"; l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=Archivo:wght@500;700;800;900&display=swap";
    document.head.appendChild(l);
  }, []);
}

const caps = "uppercase tracking-[0.12em]";

// ---- the frame: header, player bar, footer ---------------------------------------------
function Frame({ d, qs, L, children }: { d: SitePublic; qs: string; L: Look; children: ReactNode }) {
  useFont();
  const s = d.site;
  const base = `/${d.handle}/show${qs}`;
  const name = s.showName || d.show?.title || d.name;
  const p = usePlayer();
  const playing = p.track ? d.episodes.find((e) => e.slug === p.track!.slug) : undefined;
  const pct = p.dur ? (p.at / p.dur) * 100 : 0;
  return (
    <div className={`min-h-screen ${p.track ? "pb-44 sm:pb-28" : "pb-24 sm:pb-10"}`} style={{ background: L.bg, color: L.fg, fontFamily: SANS }} data-testid="bold-site">
      {s.preview && <PreviewBar note={s.previewNote} />}
      <header className="mx-auto flex max-w-6xl items-center gap-4 px-5 py-5 sm:px-8">
        <Link href={base} className={`min-w-0 text-balance text-[15px] font-black leading-tight sm:text-xl ${caps}`} style={{ color: L.fg }}>{name}</Link>
        <nav className={`ml-auto flex items-center gap-6 text-[13px] font-semibold ${caps}`} aria-label="Site">
          <Link href={base} className="hidden hover:opacity-70 sm:inline" style={{ color: L.dim }}>Episodes</Link>
          <Link href={base} className="hidden hover:opacity-70 sm:inline" style={{ color: L.dim }}>About</Link>
          <a href={`${base}#listen`} className="border-2 px-4 py-2 font-extrabold hover:opacity-80" style={{ borderColor: L.accent, color: L.accent }}>Subscribe</a>
        </nav>
      </header>
      <div className="mx-auto max-w-6xl px-5 sm:px-8"><div className="h-px" style={{ background: L.line }} /></div>
      {children}
      <footer className="mx-auto mt-16 max-w-6xl px-5 sm:px-8">
        <div className="h-px" style={{ background: L.line }} />
        <p className={`py-6 text-center text-[12px] font-semibold ${caps}`} style={{ color: L.dim }}>
          {s.poweredBy ? <>Powered by <a href="https://www.militaryvoices.io/host" className="underline underline-offset-2">Military Voices</a></> : <>© {new Date().getFullYear()} {name}</>}
        </p>
      </footer>
      {p.track && (
        <div className="fixed inset-x-0 bottom-[76px] z-40 sm:bottom-0" data-testid="site-player">
          <div className="flex items-center gap-4 px-4 py-3 sm:px-8 sm:pr-44 min-[1376px]:pr-8" style={{ background: L.fg, color: L.bg }}>
            <button type="button" onClick={p.toggle} aria-label={p.playing ? "Pause" : "Play"} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full" style={{ background: L.bg, color: L.accent }}>
              {p.playing ? <Pause className="h-5 w-5 fill-current" /> : <Play className="ml-0.5 h-5 w-5 fill-current" />}
            </button>
            <Link href={`/${d.handle}/show/${p.track.slug}${qs}`} className="min-w-0 flex-1 truncate text-[15px] font-extrabold sm:flex-none sm:basis-1/4" style={{ color: L.bg }}>{p.track.title}</Link>
            <div className="hidden min-w-0 flex-1 items-center gap-3 text-[13px] font-semibold tabular-nums sm:flex">
              <span>{hms(p.at)}</span>
              <input type="range" min={0} max={p.dur || 0} step={1} value={p.at} onChange={(e) => p.seek(Number(e.target.value))} aria-label="Seek" className="h-1.5 flex-1 cursor-pointer" style={{ accentColor: L.bg, background: `linear-gradient(to right, ${L.bg} ${pct}%, ${L.bg}26 ${pct}%)` }} />
              <span>{hms(p.dur)}</span>
            </div>
            {playing?.hasTranscript && <Link href={`/${d.handle}/show/${p.track.slug}${qs}#transcript`} className="shrink-0 text-[14px] font-extrabold underline decoration-[3px] underline-offset-4" style={{ color: L.bg, textDecorationColor: L.accent }}>Transcript</Link>}
          </div>
        </div>
      )}
    </div>
  );
}

function RingPlay({ ep, L, size = 52 }: { ep: SiteEpisode; L: Look; size?: number }) {
  const p = usePlayer();
  const mine = p.track?.audio === ep.audio;
  const on = mine && p.playing;
  return (
    <button type="button" onClick={() => (mine ? p.toggle() : p.play({ slug: ep.slug, title: ep.title, audio: ep.audio, artworkUrl: ep.artworkUrl }))} aria-label={on ? `Pause ${ep.title}` : `Play ${ep.title}`} className="flex shrink-0 items-center justify-center rounded-full border-[3px] hover:opacity-80" style={{ width: size, height: size, borderColor: L.accent, color: L.accent }} data-testid={`play-${ep.key}`}>
      {on ? <Pause className="h-5 w-5 fill-current" /> : <Play className="ml-0.5 h-5 w-5 fill-current" />}
    </button>
  );
}

const Kicker = ({ id, children, L }: { id?: string; children: ReactNode; L: Look }) => <h2 id={id} className={`scroll-mt-8 text-[14px] font-extrabold ${caps} tracking-[0.2em]`} style={{ color: L.accent }}>{children}</h2>;

// ---- home -------------------------------------------------------------------------------
export function BoldHome({ d, qs }: { d: SitePublic; qs: string }) {
  const s = d.site;
  const L = boldLook(s.colors);
  const p = usePlayer();
  const [shown, setShown] = useState(8);
  const name = s.showName || d.show?.title || d.name;
  // Their own cover art in the square, never a placeholder: their picture, else the show's cover, else their SmartLink cover or photo.
  const cover = s.heroUrl || d.show?.artworkUrl || d.heroUrl || d.avatarUrl;
  const latest = d.episodes[0];
  const latestOn = !!latest && p.track?.audio === latest.audio && p.playing;
  const sub = firstSentences(s.about || d.show?.description || d.bio || "", 190);
  const playLatest = () => { if (!latest) return; if (p.track?.audio === latest.audio) p.toggle(); else p.play({ slug: latest.slug, title: latest.title, audio: latest.audio, artworkUrl: latest.artworkUrl }); };
  const accentBtn = { background: L.accent, color: L.onAccent };
  return (
    <Frame d={d} qs={qs} L={L}>
      <main>
        <section className="mx-auto grid max-w-6xl items-end gap-8 px-5 pb-12 pt-8 sm:px-8 md:grid-cols-[1.05fr_1fr] md:gap-14 md:pt-14" data-testid="site-hero">
          <div className="min-w-0">
            <h1 className={`text-balance text-[2.2rem] font-black uppercase leading-[0.98] tracking-[-0.02em] sm:text-5xl lg:text-[3.9rem]`} style={{ color: L.fg }}>{s.headline || name}</h1>
            {sub && <p className="mt-6 max-w-lg text-pretty text-lg leading-relaxed sm:text-xl" style={{ color: L.dim }}>{sub}</p>}
            <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-4">
              {latest && (
                <button type="button" onClick={playLatest} className={`inline-flex h-14 items-center gap-3 px-7 text-[15px] font-black ${caps} hover:opacity-90`} style={accentBtn} data-testid="site-play-latest">
                  {latestOn ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}
                  {latestOn ? "Pause" : "Play latest episode"}
                </button>
              )}
              {s.sections.latest && d.episodes.length > 0 && <a href="#episodes" className={`border-b-[3px] pb-1 text-[13px] font-extrabold ${caps}`} style={{ borderColor: L.accent, color: L.fg }}>Browse episodes</a>}
            </div>
          </div>
          {cover && (
            <div className="relative aspect-square w-full overflow-hidden" style={{ background: L.panel }}>
              <FitPicture src={cover} alt={name} place={heroPlace(s, cover)} className="h-full w-full" />
              {latest && <span className={`absolute bottom-0 left-0 px-4 py-2.5 text-[12px] font-black ${caps}`} style={accentBtn}>Latest{latest.episodeNumber ? ` · Ep ${latest.episodeNumber}` : ""}</span>}
            </div>
          )}
        </section>

        {s.sections.latest && (
          <section className="mt-6">
            <div className="mx-auto max-w-6xl px-5 sm:px-8"><Kicker id="episodes" L={L}>Latest episodes</Kicker></div>
            {d.episodes.length === 0 ? (
              <p className="mx-auto mt-4 max-w-6xl px-5 text-lg sm:px-8" style={{ color: L.dim }}>Episodes will show here as soon as they're out.</p>
            ) : (
              <ul className="mt-5 border-b" style={{ borderColor: L.line }}>
                {d.episodes.slice(0, shown).map((e, i) => (
                  <li key={e.key} className="border-t" style={{ borderColor: L.line }}>
                    <div className="mx-auto grid max-w-6xl grid-cols-[2.7rem_3.5rem_1fr_auto] items-center gap-x-3 gap-y-1 px-5 py-5 sm:grid-cols-[4.5rem_4.5rem_1fr_auto_auto] lg:grid-cols-[6rem_4.5rem_1fr_auto_auto] sm:gap-x-6 sm:px-8 sm:py-6">
                      <span className="text-3xl font-black tabular-nums sm:text-5xl" style={{ color: mix(L.bg, L.fg, 0.2) }} aria-hidden="true">{e.episodeNumber || d.episodes.length - i}</span>
                      {/* The episode's picture, its guest when it has one. The title beside it is the link people read. */}
                      <Link href={`/${d.handle}/show/${e.slug}${qs}`} tabIndex={-1} aria-hidden="true" className="block h-14 w-14 sm:h-[4.5rem] sm:w-[4.5rem]">
                        {(e.artworkUrl || cover) && <FitPicture src={e.artworkUrl || cover} className="h-full w-full" />}
                      </Link>
                      <div className="min-w-0">
                        <Link href={`/${d.handle}/show/${e.slug}${qs}`} className="block text-balance text-base font-extrabold leading-tight hover:underline sm:text-[1.35rem] lg:text-[1.7rem]" style={{ color: L.fg }}>{e.title}</Link>
                        <p className={`mt-1 text-[12px] font-semibold sm:hidden ${caps}`} style={{ color: L.dim }}>{[dateOf(e.publishedAt), mins(e.durationSec)].filter(Boolean).join(" · ")}</p>
                      </div>
                      <span className={`hidden text-[12px] font-semibold sm:block ${caps}`} style={{ color: L.dim }}>{[dateOf(e.publishedAt), mins(e.durationSec)].filter(Boolean).join(" · ")}</span>
                      <RingPlay ep={e} L={L} size={48} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {d.episodes.length > shown && (
              <div className="mx-auto mt-6 max-w-6xl px-5 sm:px-8">
                <button type="button" onClick={() => setShown((n) => n + 12)} className={`inline-flex items-center gap-2 border-2 px-5 py-3 text-[13px] font-extrabold ${caps} hover:opacity-80`} style={{ borderColor: L.accent, color: L.accent }}>More episodes <ChevronDown className="h-4 w-4" /></button>
              </div>
            )}
          </section>
        )}

        {(s.about || d.bio) && (
          <section className="mx-auto mt-16 grid max-w-6xl gap-6 px-5 sm:px-8 md:grid-cols-[1fr_2fr] md:gap-12">
            <Kicker id="about" L={L}>About the show</Kicker>
            <div className="min-w-0">
              <p className="whitespace-pre-line text-pretty text-xl leading-relaxed" style={{ color: L.fg }}>{s.about || d.bio}</p>
              {(d.name || d.avatarUrl) && (
                <div className="mt-6 flex items-center gap-3">
                  {d.avatarUrl && <FitPicture src={d.avatarUrl} className="h-12 w-12 rounded-full" />}
                  <div className="text-[15px]">
                    {d.name && <p className="font-extrabold" style={{ color: L.fg }}>Hosted by {d.name}</p>}
                    <a href={`/${d.handle}`} className="underline underline-offset-4" style={{ color: L.accent }}>All my links</a>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {s.listen.length > 0 && (
          <section className="mx-auto mt-16 max-w-6xl px-5 sm:px-8">
            <Kicker id="listen" L={L}>Listen anywhere</Kicker>
            <div className="mt-5 flex flex-wrap gap-3">
              {s.listen.map((l) => (
                <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-12 items-center gap-2.5 px-4 text-[14px] font-bold hover:opacity-80" style={{ background: L.fg, color: L.bg }}>{markFor(l.url)}{l.label}</a>
              ))}
            </div>
          </section>
        )}

        {s.sections.newsletter && s.subscribeUrl && (
          <section className="mx-auto mt-16 max-w-6xl px-5 sm:px-8">
            <div className="p-6 sm:p-8" style={{ background: L.panel }}>
              <Kicker L={L}>Get new episodes by email</Kicker>
              <p className="mt-3 max-w-xl text-pretty text-xl font-bold" style={{ color: L.fg }}>One short note when a new episode is out. Leave any time.</p>
              <Signup url={s.subscribeUrl} L={L} preview={s.preview} />
            </div>
          </section>
        )}

        {s.sections.guests && (
          <section className="mx-auto mt-16 max-w-6xl px-5 sm:px-8">
            <Kicker id="guest" L={L}>Be a guest</Kicker>
            <p className="mt-3 max-w-2xl text-pretty text-lg" style={{ color: L.dim }}>Have a story this audience should hear? Tell us a little about you and what you'd talk about, and you'll hear back by email.</p>
            {/* The form is drawn for a light page, so it sits on a light card. */}
            <div className="mt-5 max-w-3xl bg-white p-5 text-slate-900 sm:p-6"><GuestForm handle={d.handle} accent={mix(L.accent, "#000000", lum(L.accent) > 0.4 ? 0.55 : 0)} /></div>
          </section>
        )}

        {s.sections.sponsors && d.brandsOn && (
          <section className="mx-auto mt-16 max-w-6xl px-5 sm:px-8">
            <div className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:p-8" style={{ background: L.panel }}>
              <p className="flex-1 text-pretty text-xl font-bold" style={{ color: L.fg }}>Reach the military and veteran community through a voice they trust. See the audience, the numbers and the ways to work together.</p>
              <a href={`/${d.handle}/brands`} className={`inline-flex shrink-0 items-center gap-2 px-5 py-3 text-[13px] font-black ${caps}`} style={accentBtn}>See the media kit <ArrowRight className="h-4 w-4" /></a>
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
  if (done) return <p className="mt-5 flex items-center gap-2 text-lg font-bold" style={{ color: L.fg }}><CheckCircle2 className="h-5 w-5" style={{ color: L.accent }} /> You're on the list. Thank you!</p>;
  return (
    <form
      className="mt-5 flex max-w-xl flex-col gap-3 sm:flex-row"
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
      <input required type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="Your email" autoComplete="email" inputMode="email" aria-label="Your email" className="h-12 min-w-0 border-2 bg-transparent sm:flex-1 px-4 text-[16px] outline-none focus:ring-2" style={{ borderColor: L.line, color: L.fg }} />
      <input value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />
      <button type="submit" disabled={busy} className={`inline-flex h-12 items-center justify-center gap-2 px-6 text-[14px] font-black ${caps} disabled:opacity-60`} style={{ background: L.accent, color: L.onAccent }}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Sign up
      </button>
      {err && <p className="text-sm font-semibold text-red-400 sm:basis-full">{err}</p>}
    </form>
  );
}

// ---- one episode ------------------------------------------------------------------------
export function BoldEpisode({ e, d, qs }: { e: SiteEpisodeFull; d: SitePublic; qs: string }) {
  const L = boldLook(d.site.colors);
  const p = usePlayer();
  const [full, setFull] = useState(false);
  const name = d.site.showName || d.show?.title || d.name;
  const mine = p.track?.audio === e.audio;
  const lines = e.transcript ?? [];
  const art = e.artworkUrl || d.show?.artworkUrl || d.heroUrl || d.avatarUrl;
  const jump = (sec: number) => p.play({ slug: e.slug, title: e.title, audio: e.audio, artworkUrl: e.artworkUrl }, sec);
  useEffect(() => { if (window.location.hash === "#transcript") document.getElementById("transcript")?.scrollIntoView(); }, [e.key]);
  return (
    <Frame d={d} qs={qs} L={L}>
      <main className="mx-auto max-w-3xl px-5 pt-8 sm:px-8">
        <Link href={`/${d.handle}/show${qs}`} className={`inline-flex items-center gap-1.5 text-[13px] font-extrabold ${caps} hover:opacity-70`} style={{ color: L.accent }}><ArrowLeft className="h-4 w-4" /> All episodes</Link>
        <div className="mt-6 flex flex-col gap-6 sm:flex-row sm:items-start">
          {art && <FitPicture src={art} className="aspect-square w-40 shrink-0 sm:w-48" />}
          <div className="min-w-0">
            <p className={`text-[13px] font-extrabold ${caps}`} style={{ color: L.accent }}>{[e.season ? `Season ${e.season}` : "", e.episodeNumber ? `Episode ${e.episodeNumber}` : ""].filter(Boolean).join(" · ") || name}</p>
            <h1 className="mt-2 text-balance text-[1.7rem] font-black uppercase leading-[1.02] tracking-[-0.01em] sm:text-[2.7rem]" style={{ color: L.fg }}>{e.title}</h1>
            <p className={`mt-3 text-[12px] font-semibold ${caps}`} style={{ color: L.dim }}>{[dateOf(e.publishedAt), mins(e.durationSec)].filter(Boolean).join(" · ")}</p>
            <div className="mt-5 flex items-center gap-3">
              <RingPlay ep={e} L={L} size={56} />
              <span className="text-lg font-bold" style={{ color: L.fg }}>{mine && p.playing ? "Playing" : mine ? "Paused" : "Play episode"}</span>
            </div>
          </div>
        </div>

        {e.notes && (
          <section className="mt-10">
            <Kicker L={L}>Show notes</Kicker>
            <div className="mt-3 whitespace-pre-line text-pretty text-lg leading-relaxed" style={{ color: L.fg }}>{e.notes}</div>
          </section>
        )}

        {lines.length > 0 && (
          <section id="transcript" className="mt-10 scroll-mt-8">
            <Kicker L={L}>Transcript</Kicker>
            <p className="mt-1 text-sm" style={{ color: L.dim }}>Tap a time to listen from there. Made automatically, so a few words may be off.</p>
            <ol className="mt-4 space-y-3">
              {(full ? lines : lines.slice(0, 18)).map((l, i) => (
                <li key={i} className="grid grid-cols-[56px_1fr] gap-3 text-[17px] leading-relaxed">
                  <button type="button" onClick={() => jump(l.at)} className="h-fit px-1.5 py-0.5 text-left text-sm font-bold tabular-nums hover:opacity-70" style={{ color: L.accent }}>{hms(l.at)}</button>
                  <p style={{ color: L.fg }}>{l.who && <span className="mr-1.5 font-extrabold">{l.who}:</span>}{l.text}</p>
                </li>
              ))}
            </ol>
            {lines.length > 18 && !full && (
              <button type="button" onClick={() => setFull(true)} className={`mt-4 inline-flex items-center gap-1.5 border-2 px-4 py-2 text-[13px] font-extrabold ${caps} hover:opacity-80`} style={{ borderColor: L.accent, color: L.accent }}>Read the whole transcript <ChevronDown className="h-4 w-4" /></button>
            )}
          </section>
        )}

        <nav className="mt-12 grid gap-3 border-t pt-6 sm:grid-cols-2" style={{ borderColor: L.line }} aria-label="More episodes">
          {e.newer ? <Link href={`/${d.handle}/show/${e.newer.slug}${qs}`} className="p-4 hover:opacity-80" style={{ background: L.panel }}><span className={`text-[12px] font-bold ${caps}`} style={{ color: L.dim }}>← Newer</span><span className="mt-1 line-clamp-2 block text-balance text-lg font-extrabold" style={{ color: L.fg }}>{e.newer.title}</span></Link> : <span />}
          {e.older && <Link href={`/${d.handle}/show/${e.older.slug}${qs}`} className="p-4 text-right hover:opacity-80" style={{ background: L.panel }}><span className={`text-[12px] font-bold ${caps}`} style={{ color: L.dim }}>Older →</span><span className="mt-1 line-clamp-2 block text-balance text-lg font-extrabold" style={{ color: L.fg }}>{e.older.title}</span></Link>}
        </nav>
      </main>
    </Frame>
  );
}
