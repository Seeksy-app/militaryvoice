import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { LogoLockupOnDark } from "@/components/Logo";
import { BrandMark, type Brand } from "@/components/BrandMark";

// The footer, on every public page.
//
// It used to live inline in the homepage and nowhere else, which meant the
// privacy policy and the terms were reachable from exactly one page on the
// site — not a good look for anything, and a real problem for the OAuth
// verification, where the reviewer is told to find them from any page.
//
// It is navy on every page, in both themes, on purpose: it is the one band
// that should read as the end of the document regardless of what colour the
// section above it happens to be.

const NAVY = "#000741";

type FooterLink = { href: string; label: string; external?: boolean };

/** Our own pages (Andrew set them up 21 Dec). youtube.com/@MilitaryVoice, without "sapp", is a stranger's channel: never link it. */
const SOCIAL: { brand: Brand; href: string; label: string }[] = [
  { brand: "youtube", href: "https://www.youtube.com/@MilitaryVoicesapp", label: "MilitaryVoices on YouTube" },
  { brand: "linkedin", href: "https://www.linkedin.com/company/military-voices", label: "MilitaryVoices on LinkedIn" },
  { brand: "facebook", href: "https://www.facebook.com/profile.php?id=61597522396504", label: "MilitaryVoices on Facebook" },
];

// Four columns that use the width (Andrew, 22 Dec: "make this best-in-class"). Only pages that exist; no Radio, no Marathon
// (their pages stay as routes, just not linked here).
const COLUMNS: { title: string; links: FooterLink[] }[] = [
  {
    title: "Product",
    links: [
      { href: "/watchfloor", label: "Studio" },
      { href: "/features#hosting", label: "Podcast hosting" },
      { href: "/features#postify", label: "Pōstify" },
      { href: "/features#stats", label: "Podcast stats" },
      { href: "/discover", label: "Discovery" },
      { href: "/pricing", label: "Pricing" },
    ],
  },
  {
    title: "For podcasters",
    links: [
      { href: "/features", label: "Features" },
      { href: "/platform", label: "Platform tour" },
      { href: "/directory", label: "Creator directory" },
      { href: "/events", label: "Events" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/about-us", label: "About us" },
      { href: "/for-brands", label: "Brands" },
      { href: "mailto:hello@militaryvoices.ai", label: "Contact", external: true },
    ],
  },
  {
    title: "Help",
    links: [
      { href: "/help", label: "Help center" },
      { href: "/faq", label: "FAQ" },
      { href: "/text-alerts", label: "Text alerts" },
      { href: "/host/dashboard", label: "Sign in" },
    ],
  },
];

const linkCls = "rounded-[4px] text-white/70 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F0A71F]/70";

// The Marathon column came off on 22 Dec (PM: no Marathon in public copy). `slug` is still accepted so the event pages that
// pass it don't change.
export function SiteFooter({ note }: { slug?: string; /** A small line above the copyright, e.g. the roadmap note on About. */ note?: string } = {}) {
  return (
    <footer className="border-t border-white/10 text-white" style={{ backgroundColor: NAVY }} data-testid="site-footer">
      {/* The same width as the top bar. pb-28: the legal row scrolls clear of the floating Ask Alex button at every width. */}
      <div className="mx-auto max-w-7xl px-5 pb-28 pt-14 sm:px-6 lg:pt-16">
        <div className="grid gap-x-8 gap-y-12 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,3fr)]">
          {/* Who we are, the way in, and where else to find us. Always the dark-ground lockup: this band is navy in both themes. */}
          <div className="max-w-sm" data-testid="footer-brand">
            <Link href="/" aria-label="MilitaryVoices.io home" className="inline-block rounded-[4px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F0A71F]/70">
              <LogoLockupOnDark className="h-12 w-auto" />
            </Link>
            <p className="mt-4 text-pretty text-[15px] leading-relaxed text-white/75" data-testid="footer-line">The all-in-one home for military and veteran&nbsp;podcasters.</p>
            <Link href="/host/dashboard?start" className="mt-5 inline-flex h-10 items-center gap-1.5 rounded-[8px] bg-[#F0A71F] px-5 text-sm font-bold text-[#1a1200] transition-colors hover:bg-[#e09a10] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80" data-testid="footer-start">
              Start free<ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <ul className="mt-6 flex items-center gap-2.5" aria-label="Follow us" data-testid="footer-social">
              {SOCIAL.map((s) => (
                <li key={s.brand}>
                  <a href={s.href} target="_blank" rel="noopener noreferrer" aria-label={s.label} className="block rounded-[8px] transition-transform hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F0A71F]/70" data-testid={`footer-social-${s.brand}`}>
                    <BrandMark brand={s.brand} tile className="h-[18px] w-[18px]" tileClassName="h-9 w-9 rounded-[8px]" title={s.label} />
                  </a>
                </li>
              ))}
            </ul>
            {/* The badge is red and blue on white: it sits on its own white tile so it reads on navy. */}
            <div className="mt-6 flex items-center gap-3" data-testid="veteran-owned">
              <img src="/veteran-owned.png" alt="" width={215} height={220} loading="lazy" className="h-14 w-auto shrink-0 rounded-[8px] bg-white p-1" data-testid="veteran-owned-badge" />
              <p className="text-xs leading-snug text-white/65"><span className="block font-semibold text-white/85">Veteran-owned business</span>Verified by the Texas Veterans&nbsp;Commission</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-8 gap-y-10 sm:grid-cols-4">
            {COLUMNS.map((c) => (
              <nav key={c.title} aria-label={c.title} data-testid="footer-column">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#F0A71F]">{c.title}</p>
                <ul className="mt-4 flex flex-col gap-2.5 text-sm">
                  {c.links.map((l) => (
                    <li key={l.label}>
                      {l.external
                        ? <a href={l.href} className={linkCls}>{l.label}</a>
                        : <Link href={l.href} className={linkCls}>{l.label}</Link>}
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-white/15 pt-6 text-xs text-white/55 sm:flex-row sm:items-center sm:justify-between" data-testid="footer-legal">
          <div>
            <p className="text-pretty">© {new Date().getFullYear()} OHIOWA Management Group LLC, the company behind MilitaryVoices.io. All rights&nbsp;reserved.</p>
            {note && <p className="mt-1 text-white/60">{note}</p>}
          </div>
          <nav className="flex shrink-0 flex-wrap gap-x-5 gap-y-2" aria-label="Legal">
            <Link href="/privacy" className={linkCls.replace("text-white/70", "text-white/55")}>Privacy Policy</Link>
            <Link href="/terms" className={linkCls.replace("text-white/70", "text-white/55")}>Terms &amp; Conditions</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
