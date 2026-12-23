import { useEffect, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { ArrowRight, BarChart3, BadgeDollarSign, CalendarCheck, Check, ChevronDown, EyeOff, Image as ImageIcon, Inbox, Info, Mail, Mic, ScanFace, Scissors, SpellCheck, Sparkles, Video } from "lucide-react";
import { NavBar } from "@/components/NavBar";
import { SiteFooter } from "@/components/SiteFooter";
import { BrandMark } from "@/components/BrandMark";
import { PlatformIcon } from "@/components/SocialIcons";
import { VCAST } from "@/components/platform/stockVideo";

// The features page (version A, Andrew 29 Nov: "Go with what you think is best"): words on the left, one of our
// screens on the right, drawn small with sample data only (the stock clip person, a sample show, role labels).
// Only what works today, except the live-transcript clip, which says Coming until Engineering says it's real.

/** Clipping a line from the live transcript isn't live yet: keep "Coming" until Engineering confirms it. */
const LIVE_CLIP_COMING = true;
const NAVY = "#053877";
const GOLD = "#F0A71F";
const HEAD = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;
const link = "inline-flex items-center gap-1 text-[15px] font-semibold text-[#053877] hover:underline dark:text-[#8ab4f8]";
const card = "rounded-2xl border border-[#e4e7ec] bg-white text-[#101828] shadow-[0_12px_32px_rgba(16,24,40,0.08)] dark:border-white/10 dark:bg-[#0d1b3d] dark:text-white";
const START = "/host/dashboard?start";

const Coming = () => <span className="ml-2 align-middle text-[12px] font-bold uppercase tracking-[0.12em] text-[#b54708] dark:text-[#fdb022]">Coming</span>;

// ---- The pictures: our screens, drawn small with sample data ------------------------------------------------

const CAP = ["I", "went", "back", "for", "my", "brothers,"];
/** One clip, one caption look. The same clip every time, so only the look changes. */
function Clip({ look, label }: { look: "animated" | "classic" | "big" | "high"; label: string }) {
  const [w, setW] = useState(0);
  useEffect(() => { const t = window.setInterval(() => setW((x) => (x + 1) % CAP.length), 520); return () => clearInterval(t); }, []);
  const pos = look === "high" ? "top-[16%]" : look === "big" ? "bottom-[16%]" : "bottom-[20%]";
  const size = look === "big" ? "text-[17px]" : "text-[13px]";
  return (
    <figure className="min-w-0">
      <div className="relative aspect-[9/16] overflow-hidden rounded-xl bg-black">
        <img src={VCAST.ray.poster} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <p className={`absolute inset-x-2 ${pos} text-center font-extrabold uppercase leading-tight ${size}`} style={{ textShadow: look === "classic" ? "0 0 3px #000, 0 0 3px #000, 0 2px 4px #000" : "0 2px 6px rgba(0,0,0,.6)" }}>
          {CAP.map((x, i) => <span key={i} className={look !== "classic" && i === w ? "" : "text-white"} style={look !== "classic" && i === w ? { color: GOLD } : undefined}>{x} </span>)}
        </p>
      </div>
      <figcaption className="mt-2 text-center text-[13px] font-semibold text-muted-foreground">{label}</figcaption>
    </figure>
  );
}
function ClipStyles() {
  return (
    <div className={`${card} p-4`}>
      <div className="grid grid-cols-4 gap-2.5">
        <Clip look="animated" label="Animated" /><Clip look="classic" label="Classic" /><Clip look="big" label="Bigger" /><Clip look="high" label="Higher" />
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#eaecf0] pt-3 text-[13px] dark:border-white/10">
        <span className="font-semibold">Every clip in</span>
        {[["16:9", "w-7 h-4"], ["9:16", "w-4 h-7"], ["1:1", "w-5 h-5"]].map(([n, s]) => <span key={n} className="flex items-center gap-1.5 text-muted-foreground"><span className={`${s} rounded-[3px] border-2 border-current`} />{n}</span>)}
        <span className="ml-auto flex items-center gap-1.5 text-muted-foreground"><PlatformIcon platform="instagram" className="h-4 w-4" /><PlatformIcon platform="tiktok" className="h-4 w-4" /><PlatformIcon platform="youtube" className="h-4 w-4" /><PlatformIcon platform="linkedin" className="h-4 w-4" /></span>
      </div>
    </div>
  );
}

const LINES = [
  ["12:04", "Host", "So what changed on the second tour?"],
  ["12:07", "Guest", "I went back for my brothers, not for the mission."],
  ["12:11", "Guest", "And that's the part nobody asks about."],
  ["12:15", "Host", "What do people get wrong when you come home?"],
  ["12:19", "Guest", "Everyone wants the war stories. Nobody asks about the calls at night."],
  ["12:24", "Guest", "I still call two of them every Sunday."],
  ["12:28", "Host", "That's the episode right there."],
];
/** The transcript as it's written live: a line arrives every second or so; one is tapped and turned into a clip. */
function LiveTranscript() {
  const [n, setN] = useState(4);
  useEffect(() => { const t = window.setInterval(() => setN((x) => (x >= LINES.length ? 3 : x + 1)), 1400); return () => clearInterval(t); }, []);
  const picked = 1;
  return (
    <div className="relative">
      <div className={`${card} overflow-hidden`}>
        <div className="flex items-center gap-2 border-b border-[#eaecf0] px-4 py-2.5 text-[13px] font-semibold dark:border-white/10">
          <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#d92d20] opacity-60" /><span className="relative h-2.5 w-2.5 rounded-full bg-[#d92d20]" /></span>
          <span className="text-[#d92d20]">Live</span><span className="text-muted-foreground">· Transcript, written as you talk</span>
        </div>
        <ol className="h-[260px] space-y-2.5 overflow-hidden px-4 py-3 text-[14px]">
          {LINES.slice(0, n).map(([t, who, w], i) => (
            <li key={i} className={`grid grid-cols-[3rem_minmax(0,1fr)] gap-2 rounded-lg px-2 py-1 ${i === picked ? "outline outline-2 outline-[#053877] dark:outline-[#8ab4f8]" : ""}`}>
              <span className="pt-0.5 text-[12px] tabular-nums text-muted-foreground">{t}</span>
              <span><b className="font-semibold">{who}:</b> {w}</span>
            </li>
          ))}
        </ol>
      </div>
      {/* The tapped line, becoming a clip. */}
      <div className={`${card} absolute -bottom-6 right-4 flex w-[250px] items-center gap-3 p-3`}>
        <div className="relative h-16 w-9 shrink-0 overflow-hidden rounded-md bg-black"><img src={VCAST.ray.poster} alt="" className="h-full w-full object-cover" /></div>
        <div className="min-w-0">
          <p className="text-[13px] font-semibold">Clip from 12:07</p>
          <p className="text-[12px] text-muted-foreground">"I went back for my brothers…"</p>
          <span className="mt-1.5 inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[12px] font-bold text-white" style={{ background: NAVY }}><Scissors className="h-3.5 w-3.5" />Make the clip</span>
        </div>
      </div>
    </div>
  );
}

const DAYS = [182, 176, 210, 195, 240, 228, 260, 251, 290, 274, 310, 298, 342, 330];
function Spark({ data, h = 90 }: { data: number[]; h?: number }) {
  const max = Math.max(...data), W = 320;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * W},${h - (v / max) * (h - 8)}`).join(" ");
  return <svg viewBox={`0 0 ${W} ${h}`} className="w-full" preserveAspectRatio="none" style={{ height: h }} aria-hidden><polyline points={pts} fill="none" stroke="currentColor" strokeWidth={2.5} className="text-[#053877] dark:text-[#8ab4f8]" /></svg>;
}
function Stats() {
  const apps: [ReactNode, string, number][] = [[<BrandMark brand="apple-podcasts" className="h-4 w-4" />, "Apple Podcasts", 46], [<BrandMark brand="spotify" className="h-4 w-4" />, "Spotify", 31], [<BrandMark brand="youtube-music" className="h-4 w-4" />, "YouTube Music", 9], [<span className="h-4 w-4 rounded bg-[#98a2b3]" />, "Other apps", 14]];
  return (
    <div className="relative">
      <div className={`${card} p-5 max-sm:pb-9`}>
        <p className="text-[13px] font-semibold text-muted-foreground">Podcast Stats · last 14 days</p>
        <p className="mt-1 flex items-baseline gap-2"><span className="text-[28px] font-bold tabular-nums">3,386</span><span className="text-[13px] text-muted-foreground">downloads, counted the way sponsors count them</span></p>
        <div className="mt-3"><Spark data={DAYS} /></div>
        <ul className="mt-3 grid gap-y-1.5 text-[13px] sm:w-[52%]">
          {apps.map(([ic, n, p]) => <li key={n} className="flex items-center gap-2">{ic}<span className="flex-1">{n}</span><b className="tabular-nums">{p}%</b></li>)}
        </ul>
      </div>
      <div className={`${card} relative -mt-5 ml-auto mr-3 w-[220px] p-4 sm:absolute sm:-right-4 sm:bottom-4 sm:mr-0 sm:mt-0`}>
        <p className="text-[13px] font-semibold text-muted-foreground">Social Analytics · views</p>
        <ul className="mt-2 space-y-1.5 text-[13px]">
          {([["instagram", "Instagram", "9,100"], ["youtube", "YouTube", "4,800"], ["tiktok", "TikTok", "2,350"]] as const).map(([p, n, v]) => <li key={p} className="flex items-center gap-2"><PlatformIcon platform={p} className="h-4 w-4" /><span className="flex-1">{n}</span><b className="tabular-nums">{v}</b></li>)}
        </ul>
      </div>
    </div>
  );
}

function Hosting() {
  const eps = [["Ep. 48 · Coming home to a stranger", "Nov 24", "Published"], ["Ep. 47 · What I tell new Marines", "Nov 17", "Published"], ["Ep. 49 · The calls at night", "Dec 1", "Scheduled"]];
  return (
    <div className={`${card} overflow-hidden`}>
      <div className="flex items-center gap-3 border-b border-[#eaecf0] px-4 py-3 dark:border-white/10">
        <p className="flex-1 text-[13px] font-semibold">Your podcast · episodes</p>
        <span className="flex items-center gap-2"><BrandMark brand="apple-podcasts" className="h-5 w-5" /><BrandMark brand="spotify" className="h-5 w-5" /><BrandMark brand="youtube" className="h-5 w-5" /><BrandMark brand="youtube-music" className="h-5 w-5" /></span>
      </div>
      <table className="w-full text-[13.5px]">
        <tbody>
          {eps.map(([t, d, s]) => (
            <tr key={t} className="border-b border-[#eaecf0] last:border-0 dark:border-white/10">
              <td className="px-4 py-3 font-medium">{t}</td>
              <td className="whitespace-nowrap px-2 py-3 tabular-nums text-muted-foreground">{d}</td>
              <td className="px-4 py-3 text-right"><span className={`inline-flex items-center gap-1.5 font-semibold ${s === "Published" ? "text-[#067647] dark:text-[#75e0a7]" : "text-[#475467] dark:text-white/70"}`}><span className={`h-2 w-2 rounded-full ${s === "Published" ? "bg-[#12805c] dark:bg-[#47cd89]" : "bg-[#98a2b3]"}`} />{s}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-[#eaecf0] px-4 py-2.5 text-[12.5px] text-muted-foreground dark:border-white/10">One RSS feed, every app.</p>
    </div>
  );
}

/** Ask my show as it works today: a listener asks on the SmartLink page and the answer comes from the episodes. */
function Ask() {
  return (
    <div className="relative pb-6">
      <div className={`${card} p-5 opacity-95`}>
        <p className="text-[13px] font-semibold text-muted-foreground">Your Social Bio Link · latest episodes</p>
        <ul className="mt-3 space-y-2.5 text-[13.5px]">
          {[["Ep. 48 · Coming home to a stranger", "52 min"], ["Ep. 47 · What I tell new Marines", "47 min"]].map(([t, d]) => (
            <li key={t} className="flex items-center gap-3"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white" style={{ background: NAVY }}><Mic className="h-4 w-4" /></span><span className="flex-1 font-medium">{t}</span><span className="tabular-nums text-muted-foreground">{d}</span></li>
          ))}
        </ul>
      </div>
      <div className={`${card} relative -mt-6 ml-auto w-[88%] p-4`}>
        <p className="flex items-center gap-2 text-[13px] font-semibold"><Sparkles className="h-4 w-4" style={{ color: GOLD }} />Ask my show</p>
        <p className="mt-3 ml-auto w-fit max-w-[85%] rounded-xl rounded-br-sm bg-[#053877] px-3 py-2 text-[13.5px] text-white">What did the guest say about coming home?</p>
        <p className="mt-2 max-w-[92%] rounded-xl rounded-bl-sm border border-[#eaecf0] px-3 py-2 text-[13.5px] leading-snug dark:border-white/15">In Ep. 48 the guest says everyone wants the war stories, but nobody asks about the calls at night. They still call two of the people they served with every Sunday. <span className="font-semibold text-[#053877] dark:text-[#8ab4f8]">Play from 12:19</span></p>
        <div className="mt-3 flex h-9 items-center rounded-lg border border-[#d0d5dd] px-3 text-[13px] text-muted-foreground dark:border-white/20">Ask this show a question…</div>
      </div>
    </div>
  );
}

// ---- The page ---------------------------------------------------------------------------------------------

type Sec = { id: string; kicker: string; title: [string, string]; body: string; more: [string, string]; pic: ReactNode; coming?: boolean };
const SECS: Sec[] = [
  { id: "postify", kicker: "Pōstify", title: ["Customize everything.", "Every clip, your way."], body: "Pick animated or classic captions, make them bigger or move them up, and every clip comes in all three shapes for every app. The same clip, your look.", more: ["How Pōstify works", "/help/postify"], pic: <ClipStyles /> },
  { id: "live", kicker: "Live Studio", title: ["Clip from your", "live transcript."], body: "The transcript writes itself while you talk. Tap the line that landed and it becomes a clip, ready before the show is over.", more: ["How the Studio works", "/help/studio"], pic: <LiveTranscript />, coming: LIVE_CLIP_COMING },
  { id: "stats", kicker: "Podcast Stats and Social Analytics", title: ["Learn what's working", "on every app."], body: "Downloads counted the way sponsors count them, and what your clips did on every app, on one page you can share with a brand.", more: ["How we count downloads", "/help/stats"], pic: <Stats /> },
  { id: "hosting", kicker: "Podcast hosting", title: ["Push episodes to", "every podcast app."], body: "Upload once. Your feed goes to Apple Podcasts, Spotify, YouTube and the rest. Unlimited audio hosting, free.", more: ["How hosting works", "/help/podcast"], pic: <Hosting /> },
  { id: "ask", kicker: "Ask my show", title: ["Your episodes answer", "your listeners."], body: "Listeners ask a question on your Social Bio Link and get an answer from your own episodes, with the moment to play. Any time of day, free on every plan.", more: ["How your Social Bio Link works", "/help/smartlink"], pic: <Ask /> },
];

// Only things that work today.
const USES: [typeof Mic, string, string][] = [
  [Mic, "Go live everywhere", "Your page, YouTube, Facebook, Twitch and more at once, from the browser."],
  [Scissors, "Clips for every app", "Three shapes, captions burned in."],
  [BadgeDollarSign, "Know your worth", "What to ask a brand, with the sums behind it."],
  [BarChart3, "Share with a brand", "A media kit with your real numbers."],
];

// More in your studio and show (Andrew, 19 Dec: "approved"): smaller things that work today, each with its help.
const MORE: [typeof Mic, string, string, string][] = [
  [ScanFace, "Check your shot and your sound", "Before you go in, see what's behind you, blur it with one switch, and hear your own voice played back.", "/help/studio#enter"],
  [EyeOff, "Backstage stays private", "Guests wait backstage with their mic off until you bring them on. Viewers and the recording never get anyone backstage.", "/help/studio#backstage"],
  [Video, "Go live and record in one press", "Go live + record does both. When you end the live show, it asks if you want to keep recording.", "/help/studio#live"],
  [Mail, "We email you when it's ready", "When a studio recording is saved, you get one email with a button to open it in your Library.", "/help/studio#record"],
  [SpellCheck, "Fix a misspelled name", "Type the right spelling once. We fix it in the transcript, captions, title, notes and the clips you pick.", "/help/podcast#fix-name"],
  [Inbox, "Send us a recording", "Paste a Zoom share link and we bring the recording into your Library, with your guest's name and photo if you add them.", "/help/send-a-recording"],
  [CalendarCheck, "Invite a guest, let them pick a time", "Send an invite with one button. With your booking page on, guests pick a time that suits you both.", "/help/guests"],
  [ImageIcon, "Post a picture, not just clips", "Your saved pictures sit beside your clips. Pick one, check the caption and post it, or download it.", "/help/postify#post"],
];

const FREE: [string, string][] = [
  ["Unlimited audio hosting", "Upload as many episodes as you like, any length. We host the audio and your feed, on every plan, free."],
  ["Your Social Bio Link", "Your own page with your episodes, clips, links and a way for brands to reach you."],
  ["Podcast Stats", "Downloads counted the way sponsors count them: bots and repeats left out."],
  ["Ask my show", "Listeners ask your show a question and get an answer from your own episodes."],
];

const FAQ: [string, string][] = [
  ["Is hosting really free?", "Yes. Unlimited audio hosting on every plan, including Growth, which is free. Your feed, your episodes, no cap on uploads."],
  ["Can I bring my show from another host?", "Yes. Paste your current feed and we copy your episodes in. Your listeners keep the feed they have."],
  ["How do you count downloads?", "The way sponsors count them: one per listener per episode per day, with bots and repeat requests left out."],
  ["What does Pōstify cost?", "Clips use credits. Each plan comes with credits every month, and Pōstify shows the cost before you start."],
  ["Do I need to install anything?", "No. The Studio, Pōstify and your stats all run in the browser."],
  ["Will viewers see someone who's backstage?", "No. Viewers and the recording only get the people on stage. Someone backstage can talk with you, but their mic and camera never reach your audience."],
  ["What if a guest's name comes out spelled wrong?", "Open the episode and press Fix a misspelled name. Type the right spelling once, and we fix it in the transcript, captions, title, notes and any clips you check."],
  ["Can I try my Studio before a guest joins?", "Yes. Add a practice guest: a stand-in picture in a guest's spot, so you can try your scenes and layouts. Only you see it. It doesn't talk, and it's never recorded or sent live."],
];

function Tip({ children, tip }: { children: ReactNode; tip: string }) {
  return (
    <span className="group relative inline-flex items-center gap-1 outline-none" tabIndex={0}>
      {children}
      <Info className="h-3.5 w-3.5 text-muted-foreground" aria-label={tip} />
      <span role="tooltip" className="pointer-events-none absolute left-0 top-full z-10 mt-1.5 w-64 rounded-lg bg-[#101828] px-3 py-2 text-[12.5px] font-normal leading-snug text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus:opacity-100">{tip}</span>
    </span>
  );
}

function Words({ s }: { s: Sec }) {
  return (
    <div className="max-w-md">
      <p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[#053877] dark:text-[#8ab4f8]">{s.kicker}{s.coming && <Coming />}</p>
      <h2 className="mt-2 text-[34px] font-bold leading-[1.08] tracking-tight text-[#000741] dark:text-white sm:text-[40px]" style={HEAD}>{s.title[0]}<br />{s.title[1]}</h2>
      <p className="mt-4 text-pretty text-[17px] leading-relaxed text-foreground/80">{s.body}</p>
      <Link href={s.more[1]} className={`mt-4 ${link}`}>{s.more[0]} <ArrowRight className="h-4 w-4" /></Link>
    </div>
  );
}

export default function Features() {
  useEffect(() => {
    const before = document.title;
    document.title = "Features · MilitaryVoices.io";
    return () => { document.title = before; };
  }, []);
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <NavBar />
      <main className="mx-auto w-full max-w-[1160px] flex-1 px-4 sm:px-8" data-testid="features-page">
        <header className="pb-14 pt-16 text-center sm:pt-24">
          <h1 className="mx-auto max-w-3xl text-balance text-[40px] font-bold leading-[1.05] tracking-tight text-[#000741] dark:text-white sm:text-[56px]" style={HEAD}>Make the show. We'll do the rest.</h1>
          <p className="mx-auto mt-5 max-w-2xl text-balance text-lg text-foreground/75">Record live, clip it, host it and see what's working, in one place built for military voices.</p>
        </header>

        <ul className="mb-20 grid gap-6 border-y border-border py-8 sm:grid-cols-2 lg:grid-cols-4">
          {USES.map(([Ic, t, d]) => (
            <li key={t} className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white" style={{ background: NAVY }}><Ic className="h-[18px] w-[18px]" /></span>
              <span><span className="block text-[15px] font-semibold">{t}</span><span className="block text-pretty text-[13.5px] leading-snug text-muted-foreground">{d}</span></span>
            </li>
          ))}
        </ul>

        <div className="space-y-24">
          {SECS.map((s) => (
            <section key={s.id} id={s.id} className="grid scroll-mt-24 items-center gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]" data-testid={`features-${s.id}`}>
              <Words s={s} />
              <div>{s.pic}</div>
            </section>
          ))}
        </div>

        <section className="mt-24 border-t border-border pt-12" data-testid="features-more">
          <h2 className="text-balance text-[28px] font-bold tracking-tight text-[#000741] dark:text-white" style={HEAD}>More in your studio and show</h2>
          <ul className="mt-6 grid gap-x-10 gap-y-7 sm:grid-cols-2">
            {MORE.map(([Ic, t, d, href]) => (
              <li key={t} className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white" style={{ background: NAVY }}><Ic className="h-[18px] w-[18px]" /></span>
                <span className="min-w-0">
                  <span className="block text-balance text-[15px] font-semibold">{t}</span>
                  <span className="mt-0.5 block text-pretty text-[14px] leading-snug text-muted-foreground">{d}</span>
                  <Link href={href} className="mt-1.5 inline-flex items-center gap-1 text-[14px] font-semibold text-[#053877] hover:underline dark:text-[#8ab4f8]">How it works <ArrowRight className="h-3.5 w-3.5" /></Link>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-20 border-t border-border pt-12">
          <h2 className="text-[28px] font-bold tracking-tight text-[#000741] dark:text-white" style={HEAD}>Free to start</h2>
          <ul className="mt-5 grid gap-3 text-[15px] sm:grid-cols-2 lg:grid-cols-4">
            {FREE.map(([t, tip]) => <li key={t} className="flex items-center gap-2"><Check className="h-4 w-4 text-[#067647] dark:text-[#75e0a7]" strokeWidth={3} /><Tip tip={tip}>{t}</Tip></li>)}
          </ul>
        </section>

        <section className="mt-20 border-t border-border pt-12">
          <h2 className="text-[28px] font-bold tracking-tight text-[#000741] dark:text-white" style={HEAD}>Questions</h2>
          <div className="mt-4 divide-y divide-border border-y border-border">
            {FAQ.map(([q, a], i) => (
              <details key={q} open={i === 0} className="group py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[16px] font-semibold">{q}<ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" /></summary>
                <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-foreground/80">{a}</p>
              </details>
            ))}
          </div>
        </section>

        <div className="flex flex-col items-center gap-3 py-20 text-center">
          <p className="text-[22px] font-bold text-[#000741] dark:text-white" style={HEAD}>Your show, all in one place.</p>
          <Link href={START} className="inline-flex h-11 items-center gap-1.5 rounded-full px-6 text-[15px] font-bold text-[#1a1200]" style={{ background: GOLD }} data-testid="features-start">Start free <ArrowRight className="h-4 w-4" /></Link>
          <Link href="/pricing" className="text-[14px] font-semibold text-[#053877] hover:underline dark:text-[#8ab4f8]">See plans and prices</Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
