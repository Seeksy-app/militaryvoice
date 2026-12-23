import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Moon, Sun, LogIn, LayoutDashboard, Menu, Bookmark, ChevronDown, ArrowRight } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { LogoLockup, LogoLockupOnDark } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTheme } from "@/lib/theme";
import { getQueryFn } from "@/lib/queryClient";
import type { ProfileRow } from "@shared/schema";
import { foundingOpen } from "@shared/tokens";
import { useRadioSwitch } from "@/lib/radioSwitch";

function scrollToAnchor(e: React.MouseEvent<HTMLAnchorElement>, href: string) {
  const hash = href.split("#")[1];
  if (!hash) return;
  const el = document.getElementById(hash);
  if (el) {
    e.preventDefault();
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    window.history.pushState(null, "", href);
  }
  // else: fall through to native navigation (different page)
}

// The platform's front door (Andrew, 25 Nov: Creator directory first, Discovery and FAQ off the bar since Ask Alex
// answers questions, Events, then Brands, then About Us). Discovery is still reached from Brands and the dashboard;
// FAQ stays in the footer.
const LINKS: { href: string; label: string; anchor?: boolean; also?: string[]; server?: boolean }[] = [
  { href: "/features", label: "Features" },
  { href: "/directory", label: "Creator Directory" },
  { href: "/events", label: "Events" },
  { href: "/for-brands", label: "Brands", also: ["/sponsor"] },
  { href: "/pricing", label: "Pricing" },
  { href: "/radio", label: "Radio" },
  { href: "/about-us", label: "About Us" },
];


/**
 * What the Features menu lists (Andrew, 22 Dec: "add the drop down effect under Features"). Only things that work today,
 * each one a real page: the big list is the products, the three columns are what you do with them. Every link is a
 * help article or a page the site already has, so nothing here can go stale on its own.
 */
const FEATURE_PRODUCTS: [string, string][] = [
  ["Studio", "/help/studio"],
  ["Podcast hosting", "/help/podcast"],
  ["Guests", "/help/guests"],
  ["Pōstify", "/help/postify"],
  ["Social", "/features"],
  ["Library", "/help/library"],
  ["Social Bio Link", "/help/smartlink"],
  ["Discovery", "/discover"],
];
const FEATURE_COLUMNS: { title: string; items: [string, string][] }[] = [
  { title: "Create", items: [["Go live and record", "/help/studio#live"], ["Check your shot and sound", "/help/studio#enter"], ["Guests wait backstage", "/help/studio#backstage"], ["Clips with captions", "/help/postify"], ["Fix a misspelled name", "/help/podcast#fix-name"]] },
  { title: "Publish", items: [["Host your podcast", "/help/podcast"], ["Send us a recording", "/help/send-a-recording"], ["Your Social Bio Link", "/help/smartlink"], ["Post to every app", "/features"], ["Ask my show", "/features#ask"]] },
  { title: "Grow", items: [["Podcast Stats", "/help/stats"], ["Find creators and guests", "/discover"], ["Put on an event", "/events"], ["Plans and prices", "/pricing"]] },
];

/**
 * The Features link with its drop-down panel (wide screens). Hover or keyboard focus opens it; the link itself still
 * goes to /features, and the small arrow beside it opens the panel for a keyboard or a tap. Esc closes it, and so does
 * leaving it, going to a page, or tabbing out. The panel is not in the page until it opens, so the words agents read
 * from the bar don't change.
 */
function FeaturesMenu({ linkClass, testid }: { linkClass: string; testid: string }) {
  const [open, setOpen] = useState(false);
  const [location] = useLocation();
  const timer = useRef<number | undefined>(undefined);
  const reduce = useReducedMotion();
  const show = () => { window.clearTimeout(timer.current); setOpen(true); };
  const hideSoon = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(false), 140); };
  useEffect(() => { setOpen(false); }, [location]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  const item = "block rounded-md py-1 text-[15px] font-medium text-foreground/85 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F0A71F] dark:hover:text-[#F0A71F]";
  return (
    <div
      className="flex items-center"
      onMouseEnter={show}
      onMouseLeave={hideSoon}
      onFocus={show}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hideSoon(); }}
    >
      <Link href="/features" className={`${linkClass} ${open ? "text-primary" : ""}`} data-testid={testid}>Features</Link>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="features-menu" aria-label="Show the Features menu" className="-ml-1.5 rounded-md p-1.5 text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F0A71F]" data-testid="button-features-menu">
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            id="features-menu"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className="absolute inset-x-0 top-full z-50 border-b border-border bg-background text-foreground shadow-[0_24px_50px_-20px_rgba(3,11,31,0.35)]"
            data-testid="features-menu"
          >
            <div className="mx-auto grid max-w-7xl gap-x-10 gap-y-8 px-4 pb-9 pt-8 sm:px-6 lg:grid-cols-[minmax(0,1.15fr)_repeat(3,minmax(0,1fr))]">
              <div>
                <p className="text-sm text-muted-foreground">Explore MilitaryVoices</p>
                <ul className="mt-4 space-y-1.5">
                  {FEATURE_PRODUCTS.map(([name, href]) => (
                    <li key={name}><Link href={href} className="block rounded-md text-[28px] font-semibold leading-[1.25] tracking-tight text-foreground/90 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F0A71F] dark:hover:text-[#F0A71F]" style={{ fontFamily: "'General Sans', 'Inter', sans-serif" }}>{name}</Link></li>
                  ))}
                </ul>
              </div>
              {FEATURE_COLUMNS.map((col) => (
                <div key={col.title}>
                  <p className="text-sm text-muted-foreground">{col.title}</p>
                  <ul className="mt-4 space-y-2.5">
                    {col.items.map(([label, href]) => <li key={label}><Link href={href} className={item}>{label}</Link></li>)}
                  </ul>
                </div>
              ))}
            </div>
            <div className="border-t border-border/70">
              <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 text-sm sm:px-6">
                <span className="text-muted-foreground">Free to start: hosting, a Social Bio Link and Studio hours.</span>
                <Link href="/features" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline dark:text-[#8ab4f8]">See every feature <ArrowRight className="h-3.5 w-3.5" /></Link>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * The station, in the bar on every page: red and pulsing while MilitaryVoices Radio is on air (a click goes straight
 * to the player), a quiet gold line with the next start when it isn't. Real: it reads the station's own clock.
 */
function RadioChip({ dark, compact = false }: { dark: boolean; compact?: boolean }) {
  const { data } = useQuery<{ day: { startAtUtc: string; endAtUtc: string } | null }>({ queryKey: ["/api/radio"], refetchInterval: 60_000, staleTime: 30_000, retry: false });
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const day = data?.day;
  if (!day) return null;
  const start = Date.parse(day.startAtUtc), end = Date.parse(day.endAtUtc);
  const on = now >= start && now < end;
  if (on) {
    return (
      <Link href="/radio" className={`inline-flex shrink-0 items-center gap-2 rounded-full bg-[#ED1C24] font-extrabold uppercase tracking-wider text-white shadow-[0_0_0_3px_rgba(237,28,36,0.25)] hover:bg-[#c8151c] ${compact ? "px-3 py-1.5 text-xs" : "px-4 py-2 text-sm"}`} data-testid="nav-radio-on-air">
        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-white" />
        On air{compact ? "" : <span className="font-semibold normal-case tracking-normal"> · MilitaryVoices Radio</span>}
      </Link>
    );
  }
  if (compact || now > end) return null;
  const when = new Date(start).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" });
  return (
    <Link href="/radio" className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-semibold ${dark ? "border-[#F0A71F]/60 text-[#F0A71F] hover:bg-[#F0A71F]/10" : "border-[#F0A71F] text-[#8a5a00] hover:bg-[#F0A71F]/10"}`} data-testid="nav-radio-next">
      MilitaryVoices Radio · {when} ET
    </Link>
  );
}

export function NavBar({ product, account, tone = "light", bare = false }: { product?: "discovery"; account?: { label: string; onClick: () => void; icon?: "saved" | "signin" }; /** "dark": sits on a navy band (the homepage), white type, the dark logo. */ tone?: "light" | "dark"; /** Inside a band that already carries the logo: no logo, not sticky. */ bare?: boolean } = {}) {
  const dark = tone === "dark";
  const [location] = useLocation();
  // The same bar on every public page (6 Oct): Discovery only swaps in its own account button.
  // Black Friday leads the bar, as plain text like the rest, while Founding Members 2026 is open (it drops out at
  // 11:59 pm ET Sun 29 Nov). It goes through the counted /go/bf link to /black-friday (Andrew, 29 Nov: "Take Black
  // Friday off the home page HERO… we can still put Black Friday in the nav bar and take them to that page").
  // Radio leaves the bar while the station is on a break (Andrew, 14 Dec).
  const radioOn = useRadioSwitch() === "on";
  const base = radioOn ? LINKS : LINKS.filter((l) => l.href !== "/radio");
  const links = foundingOpen() ? [{ href: "/go/bf?src=nav", label: "Black Friday", server: true, also: ["/black-friday"] }, ...base] : base;
  const { theme, toggle } = useTheme();

  // Signed-in podcasters see "Dashboard" instead of "Sign in". 401 → null.
  const { data: me } = useQuery<ProfileRow | null>({
    queryKey: ["/api/host/profile"],
    queryFn: getQueryFn({ on401: "returnNull" }),
    retry: false,
    staleTime: 60_000,
  });
  // A Radio booker can be signed in with no podcaster profile yet (profile answers null): the session still counts,
  // or the bar says "Sign in" over a page that says "Signed in as …" (Andrew, 1 Dec).
  const { data: sess } = useQuery<{ email: string } | null>({ queryKey: ["/api/host/session"], queryFn: getQueryFn({ on401: "returnNull" }), retry: false, staleTime: 60_000 });
  const signedIn = (me !== null && me !== undefined) || !!sess?.email;

  const linkCls = (active: boolean) =>
    dark
      ? `whitespace-nowrap rounded-md px-2.5 py-2 text-[15px] font-medium transition-colors ${active ? "text-[#F0A71F]" : "text-white/75 hover:text-white"}`
      : `whitespace-nowrap rounded-md px-2.5 py-2 text-[15px] font-medium transition-colors hover-elevate ${
          active ? "text-primary" : "text-muted-foreground"
        }`;

  return (
    <header className={bare ? "relative z-40 border-t border-white/10 text-white" : dark ? "sticky top-0 z-40 bg-[#030b1f]/95 text-white backdrop-blur" : "sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur"}>
      <div className={`mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 min-[360px]:gap-4 min-[360px]:px-4 sm:px-6 ${bare ? "lg:px-10" : ""}`}>
        {!bare && (
          <Link href="/" className="shrink-0" data-testid="link-home-logo">
            {dark ? <LogoLockupOnDark className="h-14 lg:h-[72px]" /> : <LogoLockup />}
          </Link>
        )}

        {/* Desktop links */}
        <nav className={`hidden items-center gap-3 lg:flex xl:gap-5 ${bare ? "-ml-2.5" : ""}`} aria-label="Primary">
          {links.map((link) => {
            const active = !link.anchor && (location === link.href || location.startsWith(`${link.href}/`) || !!link.also?.includes(location) || (location.startsWith("/event/") && location.endsWith(link.href)));
            const testid = `link-nav-${link.label.toLowerCase().replace(/\s+/g, "-")}`;
            if (link.href === "/features" && !dark) return <FeaturesMenu key={link.href} linkClass={linkCls(active)} testid={testid} />;
            if (link.server) return <a key={link.href} href={link.href} className={linkCls(active)} data-testid={testid}>{link.label}</a>;
            return link.anchor ? (
              <a key={link.href} href={link.href} onClick={(e) => scrollToAnchor(e, link.href)} className={linkCls(false)} data-testid={testid}>
                {link.label}
              </a>
            ) : (
              <Link key={link.href} href={link.href} className={linkCls(active)} data-testid={testid}>
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* Tighter under 360px so the menu button stays on screen at 320 (PM, 22 Dec). */}
        <div className="flex items-center gap-0.5 min-[360px]:gap-1.5">
          {account ? (
            <>
              <Button size="sm" variant="outline" className="gap-1.5 rounded-full" onClick={account.onClick} data-testid="link-nav-account">
                {account.icon === "saved" ? <Bookmark className="h-3.5 w-3.5" /> : <LogIn className="h-3.5 w-3.5" />}
                <span>{account.label}</span>
              </Button>
              {/* Signed in: the account's own home is one click away from any tool. */}
              {signedIn && (
                <Link href="/host/dashboard" data-testid="link-nav-signin">
                  <Button size="sm" className="gap-1.5 rounded-full">
                    <LayoutDashboard className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Dashboard</span>
                  </Button>
                </Link>
              )}
            </>
          ) : (
            <Link href="/host/dashboard" data-testid="link-nav-signin">
              <Button
                size="sm"
                variant={location.startsWith("/host") ? "default" : "outline"}
                className={dark ? "tap-44 gap-1.5 rounded-full border-white/25 bg-white/5 text-white hover:bg-white/15 hover:text-white" : "tap-44 gap-1.5 rounded-full"}
              >
                {signedIn ? <LayoutDashboard className="h-3.5 w-3.5" /> : <LogIn className="h-3.5 w-3.5" />}
                <span>{signedIn ? "Dashboard" : "Sign in"}</span>
              </Button>
            </Link>
          )}
          <Button
            variant="ghost"
            size="icon"
            className={dark ? "tap-44 text-white hover:bg-white/10 hover:text-white" : "tap-44"}
            onClick={toggle}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            data-testid="button-theme-toggle"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>

          {/* Mobile menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className={`tap-44 lg:hidden ${dark ? "text-white hover:bg-white/10 hover:text-white" : ""}`} aria-label="Open menu" data-testid="button-nav-menu">
                <Menu className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {links.map((link) =>
                link.server ? (
                  <DropdownMenuItem key={link.href} asChild>
                    <a href={link.href}>{link.label}</a>
                  </DropdownMenuItem>
                ) : link.anchor ? (
                  <DropdownMenuItem key={link.href} asChild>
                    <a href={link.href} onClick={(e) => scrollToAnchor(e, link.href)}>{link.label}</a>
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem key={link.href} asChild>
                    <Link href={link.href}>{link.label}</Link>
                  </DropdownMenuItem>
                ),
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
