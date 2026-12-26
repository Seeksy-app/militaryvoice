import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, Redirect, Route, Switch, useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, CalendarDays, CheckSquare, Film, LayoutDashboard, ListOrdered, LogOut, Moon, Radio, Sparkles, Sun, Users } from "lucide-react";
import { LoginCard } from "@/pages/HostDashboard";
import { useGuideFace } from "@/components/LoriGuide";
import { useDockHelp } from "@/lib/helpPlacement";
import { sideOf, STATUS_LABEL, useAlexQueue, useApprovals, useMe, useProductions, useStages, type Production, type Role, type Side } from "./api";
import { applyTheme, C, Dot, FONT_BODY, FONT_COND, FONT_MONO, readTheme, useEtClock, useLiveFonts, type Theme } from "./ui";
import Overview from "./Overview";
import Events, { EventEdit } from "./Events";
import Crew from "./Crew";
import Approvals from "./Approvals";
import ClientPortal from "./ClientPortal";
import RunOfShow from "./RunOfShow";
import Alex from "./Alex";
import StageDesk, { StageStudio } from "./StageDesk";

/**
 * Military Voices LIVE at /live (phase 1, 26 Nov 2026). MV staff and crew get Production Command (navy); a client
 * login gets only its own portal at /live/<client> (light). Packet A's API decides who sees what; these screens
 * only mirror it and never show a control the role can't use.
 */

type Ctx = { stagePick: number | null; setStage: (id: number) => void; productions: Production[]; current: Production | null; setCurrent: (id: number) => void; role: Role | null; side: Side; isAdmin: boolean; email: string; theme: Theme; setTheme: (t: Theme) => void };
const LiveCtx = createContext<Ctx | null>(null);
export const useLive = () => {
  const c = useContext(LiveCtx);
  if (!c) throw new Error("useLive outside LiveApp");
  return c;
};

/** Paths Production Command owns, so a client's slug can never be one of them. */
const OWN = ["events", "crew", "run-of-show", "ai", "control", "media", "approvals", "reports", "p"];

export default function LiveApp() {
  useLiveFonts();
  // Day is the default (PM, 29 Nov); Night is the 27 Nov navy. Remembered per browser.
  const [theme, setThemeState] = useState<Theme>(() => { const t = readTheme(); applyTheme(t); return t; });
  const setTheme = (t: Theme) => { applyTheme(t); setThemeState(t); };
  const qc = useQueryClient();
  const me = useMe();
  const signedOut = me.error?.status === 401;
  // The sign-in card refreshes every /api/host query when a code is accepted; watching the session tells us to ask again.
  const session = useQuery<{ email: string } | null>({
    queryKey: ["/api/host/session", "live"],
    queryFn: async () => { const r = await fetch("/api/host/session", { credentials: "include", cache: "no-store" }); return r.ok ? r.json() : null; },
    enabled: signedOut,
    retry: false,
  });
  useEffect(() => { if (session.data?.email) void qc.invalidateQueries({ queryKey: ["/api/production"] }); }, [session.data?.email, qc]);

  const open = !!me.data?.open;
  const prods = useProductions(open);
  const email = me.data?.email ?? "";
  const isAdmin = !!me.data?.admin;

  const [pick, setPick] = useState<number | null>(() => {
    const q = Number(new URLSearchParams(window.location.search).get("p"));
    if (q) return q;
    try { return Number(localStorage.getItem("live:prod")) || null; } catch { return null; }
  });
  const list = prods.data ?? [];
  const current = list.find((p) => p.id === pick) ?? list[0] ?? null;
  const setCurrent = (id: number) => { setPick(id); try { localStorage.setItem("live:prod", String(id)); } catch { /* private window */ } };
  const role = current?.myRole ?? (isAdmin ? "mv_admin" : null);
  const [stagePick, setStage] = useState<number | null>(null);
  const ctx = useMemo<Ctx>(() => ({ stagePick, setStage, productions: list, current, setCurrent, role, side: sideOf(role), isAdmin, email, theme, setTheme }), [stagePick, list, current, role, isAdmin, email, theme]);

  if (me.isLoading) return <Splash />;
  if (signedOut || prods.error?.status === 401) return <SignIn />;
  if (me.error) return <NotOpen text={me.error.status === 403 || me.error.status === 404 ? "Military Voices LIVE isn't open for this account." : me.error.message} email="" />;
  if (!open || prods.error?.status === 403) return <NotOpen text="Military Voices LIVE isn't open for this account." email={email} />;
  if (prods.isLoading) return <Splash />;
  if (prods.error) return <NotOpen text={prods.error.message} email={email} />;
  if (!list.length && !isAdmin) return <NotOpen text="You're not on a production yet. When the production team adds you, it shows here." email={email} />;

  return (
    <LiveCtx.Provider value={ctx}>
      {/* Arrays, not fragments: wouter's Switch only looks at its direct children. */}
      <Switch key={theme}>
        {ctx.side === "client" ? [
          <Route key="portal" path="/:slug/:tab?">{(p) => <ClientPortal slug={p.slug} tab={p.tab} />}</Route>,
          <Route key="home"><Redirect to={`/${current?.org?.slug || "portal"}`} replace /></Route>,
        ] : [
          <Route key="home" path="/"><Shell><Overview /></Shell></Route>,
          <Route key="events" path="/events"><Shell><Events /></Shell></Route>,
          <Route key="new" path="/events/new"><Shell><EventEdit id={null} /></Shell></Route>,
          <Route key="edit" path="/events/:id">{(p) => <Shell><EventEdit id={Number(p.id)} /></Shell>}</Route>,
          <Route key="crew" path="/crew"><Shell><Crew /></Shell></Route>,
          <Route key="approvals" path="/approvals"><Shell><Approvals /></Shell></Route>,
          <Route key="ros" path="/run-of-show/:view?">{(p) => <Shell><RunOfShow view={p.view ?? ""} /></Shell>}</Route>,
          <Route key="ai" path="/ai"><Shell><Alex /></Shell></Route>,
          <Route key="control" path="/control"><Shell><StageDesk key={current?.id} /></Shell></Route>,
          <Route key="studio" path="/control/studio/:id">{p => ctx.isAdmin && current ? <StageStudio key={current.id} id={Number(p.id)} /> : <Redirect to="/control" replace />}</Route>,
          ...NAV.filter((n) => n.phase > 2).map((n) => (
            <Route key={n.href} path={n.href}><Shell><ComingPage title={n.label} phase={n.phase} what={n.what ?? ""} /></Shell></Route>
          )),
          // MV can look at a client's portal exactly as the client sees it.
          <Route key="preview" path="/:slug/:tab?">{(p) => (OWN.includes(p.slug) ? <Redirect to="/" replace /> : <ClientPortal slug={p.slug} tab={p.tab} preview />)}</Route>,
        ]}
      </Switch>
    </LiveCtx.Provider>
  );
}

/* ------------------------------------------------------------------ nav */

type NavItem = { href: string; label: string; icon: typeof Users; phase: number; sides: Side[]; what?: string };
const NAV: NavItem[] = [
  { href: "/", label: "Production Command", icon: LayoutDashboard, phase: 1, sides: ["mv", "crew"] },
  { href: "/events", label: "Events", icon: CalendarDays, phase: 1, sides: ["mv", "crew"] },
  { href: "/run-of-show", label: "Run of Show", icon: ListOrdered, phase: 2, sides: ["mv", "crew"] },
  { href: "/crew", label: "Crew & Technical", icon: Users, phase: 1, sides: ["mv", "crew"] },
  { href: "/ai", label: "Alex", icon: Sparkles, phase: 2, sides: ["mv"] },
  { href: "/control", label: "Live Control", icon: Radio, phase: 2, sides: ["mv", "crew"], what: "Cameras, program, health, run of show and cues for the stage. Crew get On-Site Crew Control here." },
  { href: "/media", label: "Media Library", icon: Film, phase: 4, sides: ["mv"], what: "Recordings and clips by day, session and speaker, with rights and approval on each." },
  { href: "/approvals", label: "Approvals", icon: CheckSquare, phase: 1, sides: ["mv"] },
  { href: "/reports", label: "Reports", icon: BarChart3, phase: 4, sides: ["mv"], what: "Viewership, sponsor delivery with proof clips, incidents and the after-action report." },
];

function Shell({ children }: { children: ReactNode }) {
  const { productions, current, setCurrent, stagePick, side, email, theme, setTheme } = useLive();
  const [loc] = useLocation();
  const clock = useEtClock();
  const stages = useStages(current?.id ?? null);
  const first = (stages.data?.find(s => s.id === stagePick) ?? stages.data?.[0])?.name;
  // A production often carries its stage in its name already ("Convention · Exhibit Hall Stage").
  const stage = first && !current?.name.includes(first) ? first : "";
  const nav = NAV.filter((n) => n.sides.includes(side));
  // Counts on the nav, as on the approved mockup: Alex's drafts waiting, and approvals that are mine to decide.
  const queue = useAlexQueue(side === "mv" ? current?.id ?? null : null);
  const approvals = useApprovals(side === "mv" ? current?.id ?? null : null);
  const count: Record<string, number> = { "/ai": queue.data?.length ?? 0, "/approvals": (approvals.data ?? []).filter((a) => a.mine).length };
  return (
    <div className="flex min-h-screen flex-col" style={{ background: C.bg, color: C.ink, fontFamily: FONT_BODY, colorScheme: C.scheme, ...vars() } as React.CSSProperties} data-testid="live-shell">
      <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 border-b px-3 sm:gap-4 sm:px-4" style={{ background: C.head, borderColor: C.line }}>
        <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="Military Voices LIVE">
          <span className="hidden sm:inline text-[17px] font-bold tracking-[.06em]" style={{ fontFamily: FONT_COND }}>MILITARY VOICES</span>
          <span className="rounded px-1.5 py-px text-[13px] font-bold italic tracking-[.08em]" style={{ fontFamily: FONT_COND, background: C.mark, color: C.onMark }}>LIVE</span>
        </Link>
        <span className="hidden h-7 w-px shrink-0 sm:block" style={{ background: C.line }} aria-hidden />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-[15px] font-semibold" style={{ fontFamily: FONT_COND, letterSpacing: ".04em" }}>Production Command</p>
          {productions.length > 1 ? (
            <select
              value={current?.id ?? ""}
              onChange={(e) => setCurrent(Number(e.target.value))}
              className="-ml-1 w-full max-w-[420px] truncate rounded sm:w-auto sm:max-w-full bg-transparent px-1 text-[12.5px] outline-none hover:bg-[var(--lv-hover)]"
              style={{ color: C.muted, colorScheme: C.scheme }}
              aria-label="Production"
              data-testid="live-production-pick"
            >
              {productions.map((p) => <option key={p.id} value={p.id} style={{ background: C.bg }}>{p.name}</option>)}
            </select>
          ) : (
            <p className="truncate text-[12.5px]" style={{ color: C.muted }}>{current ? `${current.name}${stage ? ` · ${stage}` : ""}` : "No production yet"}</p>
          )}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-3">
          {current && <span className="hidden sm:inline"><Dot tone={current.status === "live" ? "live" : "gold"}>{STATUS_LABEL[current.status].toUpperCase()}</Dot></span>}
          <span className="hidden text-[13px] tabular-nums md:inline" style={{ fontFamily: FONT_MONO, color: C.muted }}>{clock}</span>
          <span className="hidden max-w-[200px] truncate text-[12.5px] xl:inline" style={{ color: C.muted }} title={email}>{email}</span>
          <AskHelp />
          <DayNight theme={theme} set={setTheme} />
          <SignOut />
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav className="hidden w-[208px] shrink-0 border-r px-2 py-3 md:block" style={{ borderColor: C.line }} aria-label="Production Command">
          {nav.map((n) => {
            const on = n.href === "/" ? loc === "/" : loc.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className="mb-0.5 flex h-11 items-center gap-2.5 rounded-md px-2.5 text-[14px] font-medium hover:bg-[var(--lv-hover)]"
                style={on ? { background: C.active, color: C.onActive } : { color: n.phase > 2 ? C.dim : C.ink }}
                data-testid={`live-nav-${n.href.slice(1) || "home"}`}
              >
                <n.icon className="h-4 w-4 shrink-0" style={{ color: on ? (C.scheme === "light" ? C.onActive : C.gold) : undefined }} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{n.label}</span>
                {n.phase > 2 && <span className="text-[10.5px]" style={{ fontFamily: FONT_MONO, color: C.dim }}>P{n.phase}</span>}
                {n.phase <= 2 && count[n.href] > 0 && <span className="min-w-[22px] rounded-full px-1.5 text-center text-[11.5px] font-bold" style={C.scheme === "light" ? { background: on ? "#ffffff" : C.active, color: on ? C.active : C.onActive } : { background: "rgba(141,182,240,.16)", color: C.info }} data-testid={`live-nav-count-${n.href.slice(1)}`}>{count[n.href]}</span>}
              </Link>
            );
          })}
        </nav>
        <main className="min-w-0 flex-1 p-3 pb-10 sm:p-4 sm:pb-10">
          {/* Phone: the same sections as a strip under the bar. */}
          <div className="-mx-3 mb-3 flex gap-1 overflow-x-auto border-b px-3 pb-2 md:hidden" style={{ borderColor: C.line }}>
            {nav.filter((n) => n.phase <= 2).map((n) => {
              const on = n.href === "/" ? loc === "/" : loc.startsWith(n.href);
              return <Link key={n.href} href={n.href} className="whitespace-nowrap rounded-md px-2.5 py-1.5 text-[13.5px] font-semibold" style={on ? { background: C.active, color: C.onActive } : { color: C.muted }}>{n.href === "/" ? "Overview" : n.label}</Link>;
            })}
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}

/** The palette's colours for Tailwind classes that can't read C (hover, accent, error text). */
const vars = () => ({ "--lv-hover": C.hover, "--lv-accent": C.accent, "--lv-bad": C.bad, "--lv-warn": C.warn, "--lv-info": C.info });

/** Ask Alex lives in the bar here, not floating over the page: floating, she sat on Decline/Approve and on the last
 *  row's buttons (PM, 29 Nov). Same chat, opened by the site's "mv:ask-alex" event; an account with its own guide gets her.
 *  The client portal (always light) passes its own colours. */
export function AskHelp({ line = C.line, ink = C.ink }: { line?: string; ink?: string }) {
  useDockHelp();
  const g = useGuideFace();
  const name = g?.name ?? "Alex";
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent("mv:ask-alex", { detail: {} }))}
      className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border pl-0.5 pr-0.5 text-[13px] font-semibold hover:bg-[var(--lv-hover)] lg:pr-3"
      style={{ borderColor: line, color: ink }}
      aria-label={`Ask ${name}`}
      title={`Ask ${name}`}
      data-testid="live-ask-alex"
    >
      <img src={g?.avatarUrl || "/alex.jpg"} alt="" className="h-[26px] w-[26px] rounded-full object-cover" />
      <span className="hidden lg:inline">Ask {name}</span>
    </button>
  );
}

/** Day / Night, two real buttons; the words show from tablet up, the sun and moon always. */
function DayNight({ theme, set }: { theme: Theme; set: (t: Theme) => void }) {
  const opts: { key: Theme; label: string; Icon: typeof Sun }[] = [{ key: "day", label: "Day", Icon: Sun }, { key: "night", label: "Night", Icon: Moon }];
  return (
    <div className="flex shrink-0 rounded-md border p-0.5" style={{ borderColor: C.line, background: C.bg }} role="radiogroup" aria-label="Look" data-testid="live-theme">
      {opts.map(({ key, label, Icon }) => {
        const on = theme === key;
        return (
          <button key={key} type="button" role="radio" aria-checked={on} aria-label={label} title={label} onClick={() => set(key)}
            className="flex h-7 items-center gap-1.5 rounded px-2 text-[12.5px] font-semibold"
            style={on ? { background: C.active, color: C.onActive } : { color: C.muted }} data-testid={`live-theme-${key}`}>
            <Icon className="h-3.5 w-3.5" aria-hidden /><span className="hidden sm:inline">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

function SignOut() {
  // Everyone gets it (Andrew, 27 Nov: "There is no logout"). An admin carries both sign-ins, so both are cleared, or
  // the admin one would quietly keep them signed in.
  const out = () => void Promise.allSettled([
    fetch("/api/admin/logout", { method: "POST", credentials: "include" }),
    fetch("/api/host/logout", { method: "POST", credentials: "include" }),
  ]).finally(() => window.location.reload());
  return (
    <button
      type="button"
      onClick={out}
      className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[13px] font-semibold hover:bg-[var(--lv-hover)]"
      style={{ color: C.muted }}
      aria-label="Sign out"
      title="Sign out"
      data-testid="live-sign-out"
    >
      {/* On a phone just the icon, so Production Command stays on one line beside Ask Alex and Day/Night. */}
      <LogOut className="h-4 w-4" aria-hidden /><span className="hidden sm:inline">Sign out</span>
    </button>
  );
}

function ComingPage({ title, phase, what }: { title: string; phase: number; what: string }) {
  return (
    <div className="max-w-[640px] rounded-lg border p-5" style={{ background: C.card, borderColor: C.line }}>
      <p className="text-[22px] font-semibold" style={{ fontFamily: FONT_COND }}>{title}</p>
      <p className="mt-1 text-[14px]" style={{ color: C.muted }}>{what}</p>
      <p className="mt-3 text-[12.5px]" style={{ fontFamily: FONT_MONO, color: C.muted }}>Coming in phase {phase}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ outside the shell (light, like the rest of the site) */

function Splash() {
  return <div className="min-h-screen" style={{ background: C.bg }} />;
}

function SignIn() {
  return (
    // The wordmark follows the look: ink on Day's light page (it was white, and vanished, PM 29 Nov), white at Night.
    <div className="min-h-screen pb-10" style={{ fontFamily: FONT_BODY, background: C.bg, color: C.ink, colorScheme: C.scheme }}>
      <div className="mx-auto flex max-w-md items-center gap-2 px-4 pt-10">
        <span className="text-[17px] font-bold tracking-[.06em]" style={{ fontFamily: FONT_COND }}>MILITARY VOICES</span>
        <span className="rounded px-1.5 py-px text-[13px] font-bold italic tracking-[.08em]" style={{ fontFamily: FONT_COND, background: C.mark, color: C.onMark }}>LIVE</span>
      </div>
      <LoginCard pending={null} />
    </div>
  );
}

function NotOpen({ text, email }: { text: string; email: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f3f5f9] px-4 text-[#0d1b2e]" style={{ fontFamily: FONT_BODY }}>
      <div className="max-w-sm rounded-xl border border-[#dde3ec] bg-white p-5 text-center">
        <p className="text-[17px] font-semibold">{text}</p>
        {email && <p className="mt-1 text-[13px] text-[#4f5d72]">Signed in as {email}.</p>}
        <p className="mt-3 text-[13px] text-[#4f5d72]">Questions? Email <a className="font-semibold text-[#1f4f8f] hover:underline" href="mailto:hello@militaryvoices.ai">hello@militaryvoices.ai</a>.</p>
      </div>
    </div>
  );
}
