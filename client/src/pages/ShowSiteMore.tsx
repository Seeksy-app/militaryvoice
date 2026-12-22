import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "wouter";
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, Loader2, Pause, Play } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import type { SiteEpisode, SiteEpisodeFull, SitePublic } from "@shared/site";
import { hms, usePlayer } from "@/lib/sitePlayer";
import { GuestForm, PreviewBar } from "@/pages/ShowSite";
import { dateOf, firstSentences, markFor, mins } from "@/pages/ShowSiteWarm";
import { lum, mix, moreLook, type Look, type MoreKind } from "@shared/siteLook";

/**
 * Templates 4 to 8 (22 Dec 2026, Andrew via PM: "5 more templates on Website"). One file, five real layouts that share the
 * host's four colors, logo, hero, sections, the cross-page player and "Powered by Military Voices":
 *   4 Plain      text first: one narrow column, no pictures in the way, ruled rows.
 *   5 Night      dark: a fixed left rail (name, Play latest, links) beside the episodes.
 *   6 Magazine   editorial: a masthead, one lead story, a row of cards, then a two-column list.
 *   7 Screen     video-first: a 16:9 stage with an "up next" column and a grid of wide thumbnails.
 *   8 Spotlight  a full-screen photo hero with the headline over it, the episodes below.
 * No new data: they draw from the same SitePublic as Classic, Warm and Bold.
 */

const SYS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const SERIF = '"Newsreader", "Iowan Old Style", "Palatino Linotype", Georgia, serif';

function useSerif(on: boolean) {
  useEffect(() => {
    if (!on || document.getElementById("warm-site-font")) return;
    const l = document.createElement("link");
    l.id = "warm-site-font"; l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,500;6..72,700;6..72,800&display=swap";
    document.head.appendChild(l);
  }, [on]);
}

// ---- what every look draws from ---------------------------------------------------------------
function useBits(d: SitePublic) {
  const s = d.site;
  const p = usePlayer();
  const name = s.showName || d.show?.title || d.name;
  const latest = d.episodes[0];
  const latestOn = !!latest && p.track?.audio === latest.audio && p.playing;
  const playLatest = () => { if (!latest) return; if (p.track?.audio === latest.audio) p.toggle(); else p.play({ slug: latest.slug, title: latest.title, audio: latest.audio, artworkUrl: latest.artworkUrl }); };
  const cover = s.heroUrl || d.show?.artworkUrl || d.heroUrl || d.avatarUrl;
  const mark = s.logoUrl || d.show?.artworkUrl || d.avatarUrl;
  const about = s.about || d.show?.description || d.bio || "";
  const hasListen = s.listen.length > 0 || (s.sections.newsletter && !!s.subscribeUrl);
  return { s, p, name, latest, latestOn, playLatest, cover, mark, about, hasListen, sub: firstSentences(about, 190) };
}
const metaOf = (e: SiteEpisode) => [e.episodeNumber ? `Ep ${e.episodeNumber}` : "", dateOf(e.publishedAt), mins(e.durationSec)].filter(Boolean).join(" · ");
const artOf = (d: SitePublic, e: SiteEpisode) => e.artworkUrl || d.show?.artworkUrl || d.heroUrl || d.avatarUrl || "";
const href = (d: SitePublic, qs: string, e: { slug: string }) => `/${d.handle}/show/${e.slug}${qs}`;

/** Play or pause one episode in the one player that follows the listener from page to page. */
function usePlay(ep: SiteEpisode) {
  const p = usePlayer();
  const mine = p.track?.audio === ep.audio;
  return { mine, on: mine && p.playing, go: () => (mine ? p.toggle() : p.play({ slug: ep.slug, title: ep.title, audio: ep.audio, artworkUrl: ep.artworkUrl })) };
}
function RoundPlay({ ep, L, size = 44, solid = false }: { ep: SiteEpisode; L: Look; size?: number; solid?: boolean }) {
  const { on, go } = usePlay(ep);
  return (
    <button type="button" onClick={go} aria-label={on ? `Pause ${ep.title}` : `Play ${ep.title}`} className="flex shrink-0 items-center justify-center rounded-full border-2 hover:opacity-80" style={{ width: size, height: size, borderColor: solid ? L.accent : L.link, background: solid ? L.accent : "transparent", color: solid ? L.onAccent : L.link }} data-testid={`play-${ep.key}`}>
      {on ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
    </button>
  );
}
/** Square-cornered play for the squarer looks. */
function SquarePlay({ ep, L, size = 44 }: { ep: SiteEpisode; L: Look; size?: number }) {
  const { on, go } = usePlay(ep);
  return (
    <button type="button" onClick={go} aria-label={on ? `Pause ${ep.title}` : `Play ${ep.title}`} className="flex shrink-0 items-center justify-center rounded-[4px] hover:opacity-85" style={{ width: size, height: size, background: L.accent, color: L.onAccent }} data-testid={`play-${ep.key}`}>
      {on ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
    </button>
  );
}

// ---- the frame: header, player bar, footer ----------------------------------------------------
function Frame({ d, qs, L, kind, overlay = false, children }: { d: SitePublic; qs: string; L: Look; kind: MoreKind; overlay?: boolean; children: ReactNode }) {
  useSerif(kind === 6);
  const { s, p, name, latest, latestOn, playLatest, mark, hasListen } = useBits(d);
  const base = `/${d.handle}/show${qs}`;
  const playing = p.track ? d.episodes.find((e) => e.slug === p.track!.slug) : undefined;
  const pct = p.dur ? (p.at / p.dur) * 100 : 0;
  const font = kind === 6 ? SERIF : SYS;
  const nav = (cls: string, style?: CSSProperties) => (
    <nav className={cls} aria-label="Site" style={style}>
      {s.sections.latest && <Link href={`${base}#episodes`}>Episodes</Link>}
      <Link href={`${base}#about`}>About</Link>
      {hasListen && <Link href={`${base}#listen`} className="font-semibold">Subscribe</Link>}
    </nav>
  );
  const footer = (
    <footer className="mx-auto mt-16 max-w-6xl px-5 sm:px-8">
      <div className="h-px" style={{ background: L.line }} />
      <p className="py-6 text-center text-[14px]" style={{ color: L.dim }}>
        {s.poweredBy ? <>Powered by <a href="https://www.militaryvoices.io/host" className="underline underline-offset-2">Military Voices</a></> : <>© {new Date().getFullYear()} {name}</>}
      </p>
    </footer>
  );
  const bar = p.track && (
    <div className="fixed inset-x-0 bottom-[76px] z-40 sm:bottom-0" data-testid="site-player">
      <div className="flex items-center gap-4 px-4 py-3 sm:px-8 sm:pr-44 min-[1376px]:pr-8" style={{ background: L.fg, color: L.bg }}>
        <button type="button" onClick={p.toggle} aria-label={p.playing ? "Pause" : "Play"} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full" style={{ background: L.bg, color: L.fg }}>
          {p.playing ? <Pause className="h-5 w-5 fill-current" /> : <Play className="ml-0.5 h-5 w-5 fill-current" />}
        </button>
        <Link href={`/${d.handle}/show/${p.track.slug}${qs}`} className="min-w-0 flex-1 truncate text-[15px] font-bold sm:flex-none sm:basis-1/4" style={{ color: L.bg }}>{p.track.title}</Link>
        <div className="hidden min-w-0 flex-1 items-center gap-3 text-[13px] tabular-nums sm:flex">
          <span>{hms(p.at)}</span>
          <input type="range" min={0} max={p.dur || 0} step={1} value={p.at} onChange={(e) => p.seek(Number(e.target.value))} aria-label="Seek" className="h-1.5 flex-1 cursor-pointer" style={{ accentColor: L.bg, background: `linear-gradient(to right, ${L.bg} ${pct}%, ${L.bg}33 ${pct}%)` }} />
          <span>{hms(p.dur)}</span>
        </div>
        {playing?.hasTranscript && <Link href={`/${d.handle}/show/${p.track.slug}${qs}#transcript`} className="shrink-0 text-[14px] font-bold underline underline-offset-4" style={{ color: L.bg }}>Transcript</Link>}
      </div>
    </div>
  );
  const pad = p.track ? "pb-44 sm:pb-28" : "pb-24 sm:pb-10";
  const shell = (inner: ReactNode) => <div className={`min-h-screen ${pad}`} style={{ background: L.bg, color: L.fg, fontFamily: font }} data-testid={`more-site-${kind}`}>{s.preview && <PreviewBar />}{inner}{bar}</div>;
  const logo = mark ? <img src={mark} alt="" className="h-9 w-9 shrink-0 rounded-[6px] object-cover" /> : null;

  if (kind === 5) {
    // Night: a left rail on a wide screen, a compact block on top on a phone.
    return shell(
      <div className="mx-auto max-w-[78rem] md:grid md:grid-cols-[17rem_minmax(0,1fr)] lg:grid-cols-[19rem_minmax(0,1fr)]">
        <aside className="px-5 pt-6 sm:px-8 md:sticky md:top-0 md:h-screen md:self-start md:overflow-y-auto md:border-r md:pb-8 md:pr-6 md:pt-10" style={{ borderColor: L.line }}>
          <Link href={base} className="flex items-center gap-3 md:block">
            {mark && <img src={mark} alt="" className="h-12 w-12 rounded-[6px] object-cover md:h-28 md:w-28" />}
            <span className="block text-balance text-lg font-bold leading-tight md:mt-4 md:text-2xl" style={{ color: L.fg }}>{name}</span>
          </Link>
          {latest && (
            <button type="button" onClick={playLatest} className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-[6px] px-5 text-[15px] font-bold hover:opacity-90 md:mt-6" style={{ background: L.accent, color: L.onAccent }} data-testid="site-play-latest">
              {latestOn ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}{latestOn ? "Pause" : "Play latest episode"}
            </button>
          )}
          {nav("mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[15px] md:flex-col md:gap-3", { color: L.dim })}
          {s.listen.length > 0 && (
            <ul className="mt-5 hidden space-y-2.5 border-t pt-5 md:block" style={{ borderColor: L.line }}>
              {s.listen.slice(0, 6).map((l) => <li key={l.id}><a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2.5 text-[14px] hover:underline" style={{ color: L.fg }}>{markFor(l.url)}{l.label}</a></li>)}
            </ul>
          )}
        </aside>
        <div className="min-w-0">{children}{footer}</div>
      </div>
    );
  }

  const header = kind === 6 ? (
    <header className="mx-auto max-w-6xl px-5 pt-6 sm:px-8">
      <div className="border-y-[3px] border-double py-5 text-center" style={{ borderColor: L.fg }}>
        <Link href={base} className="block text-balance text-[2.1rem] font-extrabold leading-none tracking-tight sm:text-6xl" style={{ color: L.fg }}>{name}</Link>
        {d.name && d.name !== name && <p className="mt-2 text-[15px] italic" style={{ color: L.dim }}>with {d.name}</p>}
      </div>
      {nav("flex justify-center gap-7 border-b py-3 text-[15px]", { borderColor: L.line, color: L.fg, fontFamily: SYS })}
    </header>
  ) : kind === 8 && overlay ? (
    <header className="absolute inset-x-0 top-0 z-20">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-5 py-5 sm:px-8">
        <Link href={base} className="flex min-w-0 items-center gap-3 text-white">{logo}<span className="text-balance text-[17px] font-bold leading-tight">{name}</span></Link>
        {nav("ml-auto flex items-center gap-5 text-[14px] font-semibold text-white [&>a]:hover:underline")}
      </div>
    </header>
  ) : kind === 7 ? (
    <header className="border-b" style={{ borderColor: L.line, background: L.panel }}>
      <div className="mx-auto flex max-w-[84rem] flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 sm:px-8">
        <Link href={base} className="flex min-w-0 items-center gap-3">{logo}<span className="text-balance text-[17px] font-bold leading-tight" style={{ color: L.fg }}>{name}</span></Link>
        {nav("ml-auto flex items-center gap-5 text-[14px] font-semibold", { color: L.dim })}
      </div>
    </header>
  ) : (
    <header className={`mx-auto flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-5 sm:px-8 ${kind === 4 ? "max-w-3xl" : "max-w-6xl"}`}>
      <Link href={base} className="flex min-w-0 items-center gap-3">{kind !== 4 && logo}<span className="text-balance text-[17px] font-bold leading-tight" style={{ color: L.fg }}>{name}</span></Link>
      {nav("ml-auto flex items-center gap-5 text-[15px]", { color: L.dim })}
    </header>
  );
  return shell(<>{header}{children}{footer}</>);
}

// ---- shared sections -------------------------------------------------------------------------
const Label = ({ id, children, L, serif = false }: { id?: string; children: ReactNode; L: Look; serif?: boolean }) => (
  <h2 id={id} className={`scroll-mt-8 text-balance ${serif ? "text-3xl font-extrabold tracking-tight sm:text-4xl" : "text-[13px] font-bold uppercase tracking-[0.16em]"}`} style={{ color: serif ? L.fg : L.link }}>{children}</h2>
);

function Listen({ d, L, style = "chips" }: { d: SitePublic; L: Look; style?: "chips" | "line" }) {
  const links = d.site.listen;
  if (!links.length) return null;
  return (
    <div className={style === "line" ? "flex flex-wrap gap-x-6 gap-y-3" : "flex flex-wrap gap-3"}>
      {links.map((l) => style === "line"
        ? <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-[16px] underline underline-offset-4 hover:opacity-70" style={{ color: L.fg }}>{markFor(l.url)}{l.label}</a>
        : <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2.5 rounded-[6px] border px-4 text-[15px] font-semibold hover:opacity-75" style={{ borderColor: L.line, background: L.panel, color: L.fg }}>{markFor(l.url)}{l.label}</a>)}
    </div>
  );
}

function Signup({ url, L, preview }: { url: string; L: Look; preview: boolean }) {
  const [f, setF] = useState({ email: "", website: "" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  if (done) return <p className="mt-4 flex items-center gap-2 text-lg font-bold" style={{ color: L.fg }}><CheckCircle2 className="h-5 w-5" style={{ color: L.link }} /> You're on the list. Thank you!</p>;
  return (
    <form
      className="mt-4 flex max-w-xl flex-col gap-3 sm:flex-row"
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
      <input required type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="Your email" autoComplete="email" inputMode="email" aria-label="Your email" className="h-12 min-w-0 rounded-[6px] border bg-transparent sm:flex-1 px-4 text-[16px] outline-none focus:ring-2" style={{ borderColor: L.line, color: L.fg }} />
      <input value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />
      <button type="submit" disabled={busy} className="inline-flex h-12 items-center justify-center gap-2 rounded-[6px] px-6 text-[15px] font-bold disabled:opacity-60" style={{ background: L.accent, color: L.onAccent }}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Sign up
      </button>
      {err && <p className="text-sm font-semibold sm:basis-full" style={{ color: L.dark ? "#f87171" : "#b91c1c" }}>{err}</p>}
    </form>
  );
}

/** About, Listen, newsletter, Be a guest and sponsors: the same sections on every look, drawn in that look's column. */
function Rest({ d, L, kind, wide = "max-w-6xl" }: { d: SitePublic; L: Look; kind: MoreKind; wide?: string }) {
  const { s, about } = useBits(d);
  const serif = kind === 6;
  const box = `mx-auto mt-14 ${wide} px-5 sm:px-8`;
  const guestAccent = L.dark ? mix(L.accent, "#000000", lum(L.accent) > 0.4 ? 0.55 : 0) : L.link;
  return (
    <>
      {(about || d.name) && (
        <section className={box}>
          <Label id="about" L={L} serif={serif}>About the show</Label>
          <div className="mt-4 grid gap-6 sm:grid-cols-[1fr_auto] sm:items-start">
            <div className="min-w-0">
              {about && <p className={`max-w-2xl whitespace-pre-line text-pretty ${serif ? "text-[1.3rem]" : "text-lg"} leading-relaxed`} style={{ color: L.fg }}>{about}</p>}
              {d.name && <p className="mt-4 text-[15px]" style={{ color: L.dim }}>Hosted by <span className="font-bold" style={{ color: L.fg }}>{d.name}</span> · <a href={`/${d.handle}`} className="underline underline-offset-4" style={{ color: L.link }}>All my links</a></p>}
            </div>
            
          </div>
        </section>
      )}
      {(s.listen.length > 0 || (s.sections.newsletter && s.subscribeUrl)) && (
        <section id="listen" className={`${box} scroll-mt-8`}>
          {s.listen.length > 0 && <><Label L={L} serif={serif}>Listen anywhere</Label><div className="mt-4"><Listen d={d} L={L} /></div></>}
          {s.sections.newsletter && s.subscribeUrl && (
            <div className={s.listen.length ? "mt-10" : ""}>
              <Label L={L} serif={serif}>Get new episodes by email</Label>
              <p className="mt-3 max-w-xl text-pretty text-lg" style={{ color: L.dim }}>One short note when a new episode is out. Leave any time.</p>
              <Signup url={s.subscribeUrl} L={L} preview={s.preview} />
            </div>
          )}
        </section>
      )}
      {s.sections.guests && (
        <section className={box}>
          <Label id="guest" L={L} serif={serif}>Be a guest</Label>
          <p className="mt-3 max-w-2xl text-pretty text-lg" style={{ color: L.dim }}>Have a story this audience should hear? Tell us a little about you and what you'd talk about, and you'll hear back by email.</p>
          {/* The form is drawn for a light page, so a dark look puts it on a light card. */}
          <div className={`mt-5 max-w-3xl rounded-[6px] ${L.dark ? "bg-white p-5 text-slate-900 sm:p-6" : ""}`}><GuestForm handle={d.handle} accent={guestAccent} /></div>
        </section>
      )}
      {s.sections.sponsors && d.brandsOn && (
        <section className={box}>
          <div className="flex flex-col gap-4 rounded-[6px] border p-6 sm:flex-row sm:items-center sm:p-8" style={{ borderColor: L.line, background: L.panel }}>
            <p className="flex-1 text-pretty text-lg font-semibold" style={{ color: L.fg }}>Reach the military and veteran community through a voice they trust. See the audience, the numbers and the ways to work together.</p>
            <a href={`/${d.handle}/brands`} className="inline-flex shrink-0 items-center gap-2 rounded-[6px] px-5 py-3 text-[15px] font-bold" style={{ background: L.accent, color: L.onAccent }}>See the media kit <ArrowRight className="h-4 w-4" /></a>
          </div>
        </section>
      )}
    </>
  );
}

function More({ onMore, L, label = "More episodes" }: { onMore: () => void; L: Look; label?: string }) {
  return <button type="button" onClick={onMore} className="inline-flex items-center gap-2 rounded-[6px] border px-5 py-3 text-[15px] font-semibold hover:opacity-75" style={{ borderColor: L.line, color: L.fg }}>{label} <ChevronDown className="h-4 w-4" /></button>;
}
const Empty = ({ L }: { L: Look }) => <p className="mt-4 text-lg" style={{ color: L.dim }}>Episodes will show here as soon as they're out.</p>;
const PlayLatest = ({ b, L, big = false }: { b: ReturnType<typeof useBits>; L: Look; big?: boolean }) => b.latest ? (
  <button type="button" onClick={b.playLatest} className={`inline-flex items-center gap-2.5 rounded-[6px] font-bold shadow-sm hover:opacity-90 ${big ? "h-14 px-7 text-[17px]" : "h-12 px-6 text-[16px]"}`} style={{ background: L.accent, color: L.onAccent }} data-testid="site-play-latest">
    {b.latestOn ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}{b.latestOn ? "Pause" : "Play latest episode"}
  </button>
) : null;

// ---- 4 · Plain -------------------------------------------------------------------------------
function PlainHome({ d, qs, L }: { d: SitePublic; qs: string; L: Look }) {
  const b = useBits(d);
  const [shown, setShown] = useState(10);
  return (
    <Frame d={d} qs={qs} L={L} kind={4}>
      <main>
        <section className="mx-auto max-w-3xl px-5 pb-4 pt-10 sm:px-8 sm:pt-16" data-testid="site-hero">
          <h1 className="text-balance text-[2.3rem] font-semibold leading-[1.08] tracking-tight sm:text-5xl" style={{ color: L.fg }}>{b.s.headline || b.name}</h1>
          {b.sub && <p className="mt-5 max-w-xl text-pretty text-xl leading-relaxed" style={{ color: L.dim }}>{b.sub}</p>}
          <div className="mt-7 flex flex-wrap items-center gap-x-7 gap-y-3">
            <PlayLatest b={b} L={L} />
            {b.s.sections.latest && d.episodes.length > 1 && <a href="#episodes" className="text-[16px] font-semibold underline underline-offset-4" style={{ color: L.fg }}>All episodes</a>}
          </div>
        </section>
        {b.s.sections.latest && (
          <section className="mx-auto mt-12 max-w-3xl px-5 sm:px-8">
            <Label id="episodes" L={L}>Episodes</Label>
            {d.episodes.length === 0 ? <Empty L={L} /> : (
              <ul className="mt-3 border-b" style={{ borderColor: L.line }}>
                {d.episodes.slice(0, shown).map((e) => (
                  <li key={e.key} className="grid grid-cols-[1fr_auto] items-start gap-x-4 gap-y-1 border-t py-5" style={{ borderColor: L.line }}>
                    <div className="min-w-0">
                      <p className="text-[13px] tabular-nums" style={{ color: L.dim }}>{metaOf(e)}</p>
                      <Link href={href(d, qs, e)} className="mt-1 block text-balance text-xl font-semibold leading-snug hover:underline" style={{ color: L.fg }}>{e.title}</Link>
                      {e.summary && <p className="mt-1.5 line-clamp-2 text-pretty text-[16px] leading-relaxed" style={{ color: L.dim }}>{e.summary}</p>}
                    </div>
                    <RoundPlay ep={e} L={L} />
                  </li>
                ))}
              </ul>
            )}
            {d.episodes.length > shown && <div className="mt-6"><More onMore={() => setShown((n) => n + 15)} L={L} /></div>}
          </section>
        )}
        <Rest d={d} L={L} kind={4} wide="max-w-3xl" />
      </main>
    </Frame>
  );
}

// ---- 5 · Night -------------------------------------------------------------------------------
function NightHome({ d, qs, L }: { d: SitePublic; qs: string; L: Look }) {
  const b = useBits(d);
  const [shown, setShown] = useState(8);
  return (
    <Frame d={d} qs={qs} L={L} kind={5}>
      <main>
        <section className="px-5 pb-6 pt-8 sm:px-8 md:pt-12" data-testid="site-hero">
          <h1 className="text-balance text-[2.1rem] font-extrabold leading-[1.05] tracking-tight sm:text-5xl" style={{ color: L.fg }}>{b.s.headline || b.name}</h1>
          {b.sub && <p className="mt-4 max-w-xl text-pretty text-lg leading-relaxed" style={{ color: L.dim }}>{b.sub}</p>}
          {b.latest && (
            <div className="mt-7 flex items-center gap-4 rounded-[6px] border p-3 sm:gap-5 sm:p-4" style={{ borderColor: L.line, background: L.panel }}>
              {artOf(d, b.latest) && <img src={artOf(d, b.latest)} alt="" className="h-16 w-16 shrink-0 rounded-[4px] object-cover sm:h-28 sm:w-28" />}
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-bold uppercase tracking-[0.16em]" style={{ color: L.link }}>Latest{b.latest.episodeNumber ? ` · Ep ${b.latest.episodeNumber}` : ""}</p>
                <Link href={href(d, qs, b.latest)} className="mt-1 line-clamp-3 block text-balance text-[16px] font-bold leading-snug hover:underline sm:text-2xl" style={{ color: L.fg }}>{b.latest.title}</Link>
                <p className="mt-1 text-[13px]" style={{ color: L.dim }}>{metaOf(b.latest)}</p>
              </div>
              <SquarePlay ep={b.latest} L={L} size={52} />
            </div>
          )}
        </section>
        {b.s.sections.latest && (
          <section className="px-5 sm:px-8">
            <Label id="episodes" L={L}>Episodes</Label>
            {d.episodes.length === 0 ? <Empty L={L} /> : (
              <ul className="mt-3 border-b" style={{ borderColor: L.line }}>
                {d.episodes.slice(0, shown).map((e) => (
                  <li key={e.key} className="flex items-center gap-4 border-t py-4" style={{ borderColor: L.line }}>
                    {artOf(d, e) && <img src={artOf(d, e)} alt="" loading="lazy" className="hidden h-14 w-14 shrink-0 rounded-[4px] object-cover sm:block" />}
                    <div className="min-w-0 flex-1">
                      <Link href={href(d, qs, e)} className="block text-balance text-[17px] font-semibold leading-snug hover:underline" style={{ color: L.fg }}>{e.title}</Link>
                      <p className="mt-0.5 text-[13px]" style={{ color: L.dim }}>{metaOf(e)}</p>
                    </div>
                    <RoundPlay ep={e} L={L} />
                  </li>
                ))}
              </ul>
            )}
            {d.episodes.length > shown && <div className="mt-6"><More onMore={() => setShown((n) => n + 15)} L={L} /></div>}
          </section>
        )}
        <Rest d={d} L={L} kind={5} wide="max-w-none" />
      </main>
    </Frame>
  );
}

// ---- 6 · Magazine ----------------------------------------------------------------------------
function MagazineHome({ d, qs, L }: { d: SitePublic; qs: string; L: Look }) {
  const b = useBits(d);
  const [shown, setShown] = useState(10);
  const lead = d.episodes[0];
  const cards = d.episodes.slice(1, 4);
  const rest = d.episodes.slice(4, 4 + shown);
  return (
    <Frame d={d} qs={qs} L={L} kind={6}>
      <main>
        {b.s.sections.latest && (
          <section className="mx-auto max-w-6xl px-5 pt-8 sm:px-8" data-testid="site-hero">
            {b.s.headline && <p className="mb-6 text-balance text-center text-xl italic sm:text-2xl" style={{ color: L.dim }}>{b.s.headline}</p>}
            {lead ? (
              <article className={`grid gap-6 md:gap-10 ${artOf(d, lead) ? "md:grid-cols-[1.35fr_1fr]" : ""}`}>
                {artOf(d, lead) ? <Link href={href(d, qs, lead)} className="block"><Fit src={b.s.heroUrl && !lead.artworkUrl ? b.s.heroUrl : artOf(d, lead)} lazy={false} className="aspect-[4/3] w-full" /></Link> : null}
                <div className="flex min-w-0 flex-col justify-center">
                  <p className="text-[13px] font-bold uppercase tracking-[0.18em]" style={{ color: L.link, fontFamily: SYS }}>Latest episode{lead.episodeNumber ? ` · No. ${lead.episodeNumber}` : ""}</p>
                  <Link href={href(d, qs, lead)} className="mt-3 block text-balance text-[2rem] font-extrabold leading-[1.05] tracking-tight hover:underline sm:text-5xl" style={{ color: L.fg }}>{lead.title}</Link>
                  {lead.summary && <p className="mt-4 line-clamp-4 text-pretty text-xl leading-relaxed" style={{ color: L.dim }}>{lead.summary}</p>}
                  <p className="mt-4 text-[14px]" style={{ color: L.dim, fontFamily: SYS }}>{metaOf(lead)}</p>
                  <div className="mt-5" style={{ fontFamily: SYS }}><PlayLatest b={b} L={L} /></div>
                </div>
              </article>
            ) : <Empty L={L} />}
            {cards.length > 0 && (
              <div className="mt-12 border-t-2 pt-6" style={{ borderColor: L.fg }}>
                <Label id="episodes" L={L}>More from the show</Label>
                <div className="mt-5 grid gap-8 sm:grid-cols-3">
                  {cards.map((e) => (
                    <article key={e.key} className="flex min-w-0 gap-4 sm:flex-col sm:gap-0">
                      {artOf(d, e) && <Link href={href(d, qs, e)} className="block w-28 shrink-0 sm:w-full"><Fit src={artOf(d, e)} className="aspect-square w-full sm:aspect-[3/2]" /></Link>}
                      <div className="flex min-w-0 flex-1 flex-col">
                        <Link href={href(d, qs, e)} className="block text-balance text-xl font-bold leading-tight hover:underline sm:mt-3 sm:text-2xl" style={{ color: L.fg }}>{e.title}</Link>
                        <div className="mt-auto flex items-center justify-between gap-3 pt-2"><p className="text-[13px]" style={{ color: L.dim, fontFamily: SYS }}>{metaOf(e)}</p><RoundPlay ep={e} L={L} size={38} /></div>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}
            {d.episodes.length > 4 && (
              <div className="mt-12 border-t pt-6" style={{ borderColor: L.line }}>
                <Label L={L}>Earlier episodes</Label>
                <ul className="mt-4 grid gap-x-12 md:grid-cols-2">
                  {rest.map((e) => (
                    <li key={e.key} className="flex items-start gap-4 border-b py-4" style={{ borderColor: L.line }}>
                      <div className="min-w-0 flex-1">
                        <Link href={href(d, qs, e)} className="block text-balance text-xl font-bold leading-snug hover:underline" style={{ color: L.fg }}>{e.title}</Link>
                        <p className="mt-1 text-[13px]" style={{ color: L.dim, fontFamily: SYS }}>{metaOf(e)}</p>
                      </div>
                      <RoundPlay ep={e} L={L} size={38} />
                    </li>
                  ))}
                </ul>
                {d.episodes.length > 4 + shown && <div className="mt-6" style={{ fontFamily: SYS }}><More onMore={() => setShown((n) => n + 20)} L={L} /></div>}
              </div>
            )}
          </section>
        )}
        <Rest d={d} L={L} kind={6} />
      </main>
    </Frame>
  );
}

// ---- 7 · Screen ------------------------------------------------------------------------------
/** A 16:9 picture: the episode's art cropped wide, never stretched; a plain panel when there is none. */
/** A picture in a box that may be the wrong shape. Square art (a cover) is shown whole on a soft blur of itself, so the art's own title is never sliced; anything else fills the box. */
function Fit({ src, className = "", lazy = true }: { src: string; className?: string; lazy?: boolean }) {
  const [sq, setSq] = useState(false);
  return (
    <span className={`relative block overflow-hidden bg-black/10 ${className}`}>
      {sq && <img src={src} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-60 blur-2xl" />}
      <img
        src={src}
        alt=""
        loading={lazy ? "lazy" : undefined}
        onLoad={(e) => { const i = e.currentTarget; const r = i.naturalWidth / Math.max(1, i.naturalHeight); setSq(r > 0.85 && r < 1.18); }}
        className={`relative block h-full w-full ${sq ? "object-contain" : "object-cover"}`}
      />
    </span>
  );
}
function Wide({ src, L, children, className = "", label = "" }: { src: string; L: Look; children?: ReactNode; className?: string; label?: string }) {
  return <div className={`relative aspect-video w-full overflow-hidden rounded-[6px] ${className}`} style={{ background: src ? (L.dark ? L.panel : mix(L.bg, L.fg, 0.1)) : L.veil }}>{src ? <Fit src={src} className="absolute inset-0 h-full w-full" /> : label ? <span className="absolute inset-0 flex items-center justify-center px-8 text-center text-balance text-2xl font-bold text-white/85 sm:text-4xl">{label}</span> : null}{children}</div>;
}
function Thumb({ ep, L, d, qs }: { ep: SiteEpisode; L: Look; d: SitePublic; qs: string }) {
  const { on, go } = usePlay(ep);
  return (
    <Wide src={artOf(d, ep)} L={L}>
      <button type="button" onClick={go} aria-label={on ? `Pause ${ep.title}` : `Play ${ep.title}`} className="absolute inset-0 flex items-center justify-center bg-black/10 hover:bg-black/25" data-testid={`play-${ep.key}`}>
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/70 text-white">{on ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}</span>
      </button>
      {ep.durationSec > 0 && <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded-[3px] bg-black/80 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">{mins(ep.durationSec)}</span>}
    </Wide>
  );
}
function ScreenHome({ d, qs, L }: { d: SitePublic; qs: string; L: Look }) {
  const b = useBits(d);
  const [shown, setShown] = useState(9);
  const lead = b.latest;
  const after = Math.max(0, d.episodes.length - 1);
  const nextN = Math.min(5, Math.ceil(after / 2));
  const next = d.episodes.slice(1, 1 + nextN);
  const grid = d.episodes.slice(1 + nextN, 1 + nextN + shown);
  const stageSrc = lead ? (b.s.heroUrl || artOf(d, lead)) : b.cover;
  return (
    <Frame d={d} qs={qs} L={L} kind={7}>
      <main className="mx-auto max-w-[84rem] px-5 pt-6 sm:px-8 sm:pt-8">
        <section className={`grid gap-6 ${next.length ? "lg:grid-cols-[minmax(0,1fr)_22rem]" : ""}`} data-testid="site-hero">
          <div className="min-w-0">
            <Wide src={stageSrc} L={L} label={b.name} className="!rounded-[8px]">
              {lead && (
                <button type="button" onClick={b.playLatest} aria-label={b.latestOn ? "Pause latest episode" : "Play latest episode"} className="absolute inset-0 flex items-center justify-center bg-gradient-to-t from-black/60 via-black/5 to-black/0 hover:from-black/70">
                  <span className="flex h-16 w-16 items-center justify-center rounded-full text-white shadow-lg sm:h-20 sm:w-20" style={{ background: L.accent, color: L.onAccent }}>{b.latestOn ? <Pause className="h-7 w-7 fill-current" /> : <Play className="ml-1 h-7 w-7 fill-current" />}</span>
                </button>
              )}
            </Wide>
            <h1 className="mt-4 text-balance text-[1.6rem] font-bold leading-tight tracking-tight sm:text-4xl" style={{ color: L.fg }}>{b.s.headline || (lead ? lead.title : b.name)}</h1>
            <p className="mt-1.5 text-[14px]" style={{ color: L.dim }}>{b.s.headline && lead ? <>Latest: <Link href={href(d, qs, lead)} className="font-semibold hover:underline" style={{ color: L.fg }}>{lead.title}</Link> · </> : null}{lead ? metaOf(lead) : ""}</p>
            {b.sub && <p className="mt-3 max-w-2xl text-pretty text-[17px] leading-relaxed" style={{ color: L.dim }}>{b.sub}</p>}
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <PlayLatest b={b} L={L} />
              {d.youtubeUrl && <a href={d.youtubeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-12 items-center gap-2.5 rounded-[6px] border px-5 text-[16px] font-semibold hover:opacity-75" style={{ borderColor: L.line, background: L.panel, color: L.fg }}><BrandMark brand="youtube" className="h-5 w-5" />Watch on YouTube</a>}
            </div>
          </div>
          {next.length > 0 && b.s.sections.latest && (
            <aside className="min-w-0" aria-label="Up next">
              <Label L={L}>Up next</Label>
              <ul className="mt-3 space-y-4">
                {next.map((e) => (
                  <li key={e.key} className="grid grid-cols-[9.5rem_1fr] gap-3 lg:grid-cols-[10rem_1fr]">
                    <Thumb ep={e} L={L} d={d} qs={qs} />
                    <div className="min-w-0">
                      <Link href={href(d, qs, e)} className="line-clamp-3 block text-balance text-[15px] font-semibold leading-snug hover:underline" style={{ color: L.fg }}>{e.title}</Link>
                      <p className="mt-1 text-[12.5px]" style={{ color: L.dim }}>{metaOf(e)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </aside>
          )}
        </section>
        {b.s.sections.latest && (
          <section className="mt-12">
            <Label id="episodes" L={L}>Episodes</Label>
            {d.episodes.length === 0 ? <Empty L={L} /> : grid.length === 0 ? <p className="mt-3 text-[15px]" style={{ color: L.dim }}>More episodes will show here as they come out.</p> : (
              <ul className="mt-4 grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
                {grid.map((e) => (
                  <li key={e.key} className="min-w-0">
                    <Thumb ep={e} L={L} d={d} qs={qs} />
                    <Link href={href(d, qs, e)} className="mt-2.5 line-clamp-2 block text-balance text-[16px] font-semibold leading-snug hover:underline" style={{ color: L.fg }}>{e.title}</Link>
                    <p className="mt-1 text-[13px]" style={{ color: L.dim }}>{metaOf(e)}</p>
                  </li>
                ))}
              </ul>
            )}
            {d.episodes.length > 1 + nextN + shown && <div className="mt-8"><More onMore={() => setShown((n) => n + 12)} L={L} /></div>}
          </section>
        )}
        <Rest d={d} L={L} kind={7} wide="max-w-none !px-0" />
      </main>
    </Frame>
  );
}

// ---- 8 · Spotlight ---------------------------------------------------------------------------
function SpotlightHome({ d, qs, L }: { d: SitePublic; qs: string; L: Look }) {
  const b = useBits(d);
  const [shown, setShown] = useState(8);
  const own = b.s.heroUrl || d.heroUrl;
  const photo = own || d.show?.artworkUrl || d.avatarUrl;
  return (
    <Frame d={d} qs={qs} L={L} kind={8} overlay>
      <main>
        <section className="relative flex min-h-[34rem] items-end overflow-hidden sm:min-h-[44rem] lg:min-h-[48rem]" style={{ background: L.veil, height: "min(92svh, 56rem)" }} data-testid="site-hero">
          {photo && <img src={photo} alt="" className={`absolute inset-0 h-full w-full object-cover object-top ${own ? "" : "scale-125 blur-2xl"}`} />}
          <div className="absolute inset-0" style={{ background: `linear-gradient(to top, ${L.veil}f2 0%, ${L.veil}cc 42%, ${L.veil}59 70%, ${L.veil}80 100%)` }} />
          <div className="relative mx-auto w-full max-w-6xl px-5 pb-10 pt-28 sm:px-8 sm:pb-16">
            {d.name && <p className="text-[13px] font-bold uppercase tracking-[0.2em] text-white/80">Hosted by {d.name}</p>}
            <h1 className="mt-3 max-w-4xl text-balance text-[2.8rem] font-extrabold leading-[0.98] tracking-tight text-white sm:text-7xl lg:text-[5.5rem]">{b.s.headline || b.name}</h1>
            {b.sub && <p className="mt-5 max-w-xl text-pretty text-lg leading-relaxed text-white/85 sm:text-xl">{b.sub}</p>}
            <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
              <PlayLatest b={b} L={L} big />
              {b.hasListen && <a href="#listen" className="text-[16px] font-semibold text-white underline underline-offset-4 hover:opacity-80">Subscribe</a>}
            </div>
          </div>
        </section>
        {b.s.sections.latest && (
          <section className="mx-auto mt-14 max-w-4xl px-5 sm:px-8">
            <Label id="episodes" L={L} serif>Episodes</Label>
            {d.episodes.length === 0 ? <Empty L={L} /> : (
              <ul className="mt-4 border-b" style={{ borderColor: L.line }}>
                {d.episodes.slice(0, shown).map((e) => (
                  <li key={e.key} className="flex items-center gap-4 border-t py-4 sm:gap-5" style={{ borderColor: L.line }}>
                    {artOf(d, e) && <img src={artOf(d, e)} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-[6px] object-cover sm:h-20 sm:w-20" />}
                    <div className="min-w-0 flex-1">
                      <Link href={href(d, qs, e)} className="line-clamp-2 block text-balance text-[17px] font-bold leading-snug hover:underline sm:text-xl" style={{ color: L.fg }}>{e.title}</Link>
                      <p className="mt-1 text-[13px]" style={{ color: L.dim }}>{metaOf(e)}</p>
                    </div>
                    <RoundPlay ep={e} L={L} solid />
                  </li>
                ))}
              </ul>
            )}
            {d.episodes.length > shown && <div className="mt-6"><More onMore={() => setShown((n) => n + 12)} L={L} /></div>}
          </section>
        )}
        <Rest d={d} L={L} kind={8} wide="max-w-4xl" />
      </main>
    </Frame>
  );
}

// ---- the home page, by look -------------------------------------------------------------------
export function MoreHome({ d, qs, kind }: { d: SitePublic; qs: string; kind: MoreKind }) {
  const L = moreLook(kind, d.site.colors);
  if (kind === 4) return <PlainHome d={d} qs={qs} L={L} />;
  if (kind === 5) return <NightHome d={d} qs={qs} L={L} />;
  if (kind === 6) return <MagazineHome d={d} qs={qs} L={L} />;
  if (kind === 7) return <ScreenHome d={d} qs={qs} L={L} />;
  return <SpotlightHome d={d} qs={qs} L={L} />;
}

// ---- one episode: the same page on every look, in that look's colors, type and frame ---------------
export function MoreEpisode({ e, d, qs, kind }: { e: SiteEpisodeFull; d: SitePublic; qs: string; kind: MoreKind }) {
  const L = moreLook(kind, d.site.colors);
  const p = usePlayer();
  const [full, setFull] = useState(false);
  const name = d.site.showName || d.show?.title || d.name;
  const mine = p.track?.audio === e.audio;
  const lines = e.transcript ?? [];
  const art = e.artworkUrl || d.show?.artworkUrl || d.heroUrl || d.avatarUrl;
  const serif = kind === 6;
  const jump = (sec: number) => p.play({ slug: e.slug, title: e.title, audio: e.audio, artworkUrl: e.artworkUrl }, sec);
  useEffect(() => { if (window.location.hash === "#transcript") document.getElementById("transcript")?.scrollIntoView(); }, [e.key]);
  const wideArt = kind === 7;
  const kicker = [e.season ? `Season ${e.season}` : "", e.episodeNumber ? `Episode ${e.episodeNumber}` : ""].filter(Boolean).join(" · ") || name;
  const info = (
    <div className="min-w-0">
      <p className="text-[13px] font-bold uppercase tracking-[0.16em]" style={{ color: L.link, fontFamily: SYS }}>{kicker}</p>
      <h1 className={`mt-2 text-balance font-extrabold leading-[1.08] tracking-tight ${kind === 4 ? "text-[1.9rem] font-semibold sm:text-4xl" : "text-[1.8rem] sm:text-[2.6rem]"}`} style={{ color: L.fg }}>{e.title}</h1>
      <p className="mt-3 text-[14px]" style={{ color: L.dim, fontFamily: SYS }}>{[dateOf(e.publishedAt), mins(e.durationSec)].filter(Boolean).join(" · ")}</p>
      <div className="mt-5 flex items-center gap-3" style={{ fontFamily: SYS }}>
        <RoundPlay ep={e} L={L} size={54} solid />
        <span className="text-lg font-bold" style={{ color: L.fg }}>{mine && p.playing ? "Playing" : mine ? "Paused" : "Play episode"}</span>
      </div>
    </div>
  );
  return (
    <Frame d={d} qs={qs} L={L} kind={kind}>
      <main className={`mx-auto px-5 pt-8 sm:px-8 ${kind === 5 ? "max-w-3xl" : wideArt ? "max-w-4xl" : "max-w-3xl"}`}>
        <Link href={`/${d.handle}/show${qs}`} className="inline-flex items-center gap-1.5 text-[14px] font-semibold hover:underline" style={{ color: L.link, fontFamily: SYS }}><ArrowLeft className="h-4 w-4" /> All episodes</Link>
        {wideArt ? (
          <div className="mt-5">{art && <Wide src={art} L={L} className="!rounded-[8px]" />}<div className="mt-5">{info}</div></div>
        ) : (
          <div className={`mt-6 flex flex-col gap-6 ${kind === 4 ? "" : "sm:flex-row sm:items-start"}`}>
            {art && kind !== 4 && <Fit src={art} lazy={false} className={`shrink-0 ${kind === 6 ? "aspect-[4/3] w-full sm:w-64" : "aspect-square w-40 rounded-[6px] sm:w-48"}`} />}
            {info}
          </div>
        )}

        {e.notes && (
          <section className="mt-10">
            <Label L={L} serif={serif}>Show notes</Label>
            <div className={`mt-3 whitespace-pre-line text-pretty leading-relaxed ${serif ? "text-[1.25rem]" : "text-[17px]"}`} style={{ color: L.fg }}>{e.notes}</div>
          </section>
        )}

        {lines.length > 0 && (
          <section id="transcript" className="mt-10 scroll-mt-8">
            <Label L={L} serif={serif}>Transcript</Label>
            <p className="mt-1 text-sm" style={{ color: L.dim, fontFamily: SYS }}>Tap a time to listen from there. Made automatically, so a few words may be off.</p>
            <ol className="mt-4 space-y-3">
              {(full ? lines : lines.slice(0, 18)).map((l, i) => (
                <li key={i} className="grid grid-cols-[56px_1fr] gap-3 text-[17px] leading-relaxed">
                  <button type="button" onClick={() => jump(l.at)} className="h-fit px-1.5 py-0.5 text-left text-sm font-bold tabular-nums hover:opacity-70" style={{ color: L.link, fontFamily: SYS }}>{hms(l.at)}</button>
                  <p style={{ color: L.fg }}>{l.who && <span className="mr-1.5 font-bold">{l.who}:</span>}{l.text}</p>
                </li>
              ))}
            </ol>
            {lines.length > 18 && !full && <div className="mt-4"><More onMore={() => setFull(true)} L={L} label="Read the whole transcript" /></div>}
          </section>
        )}

        <nav className="mb-2 mt-12 grid gap-3 border-t pt-6 sm:grid-cols-2" style={{ borderColor: L.line }} aria-label="More episodes">
          {e.newer ? <Link href={`/${d.handle}/show/${e.newer.slug}${qs}`} className="rounded-[6px] border p-4 hover:opacity-80" style={{ borderColor: L.line, background: L.panel }}><span className="text-[12px] font-bold uppercase tracking-[0.14em]" style={{ color: L.dim, fontFamily: SYS }}>← Newer</span><span className="mt-1 line-clamp-2 block text-balance text-lg font-bold" style={{ color: L.fg }}>{e.newer.title}</span></Link> : <span />}
          {e.older && <Link href={`/${d.handle}/show/${e.older.slug}${qs}`} className="rounded-[6px] border p-4 text-right hover:opacity-80" style={{ borderColor: L.line, background: L.panel }}><span className="text-[12px] font-bold uppercase tracking-[0.14em]" style={{ color: L.dim, fontFamily: SYS }}>Older →</span><span className="mt-1 line-clamp-2 block text-balance text-lg font-bold" style={{ color: L.fg }}>{e.older.title}</span></Link>}
        </nav>
      </main>
    </Frame>
  );
}
