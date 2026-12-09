import { Link } from "wouter";
import { LogoLockupOnDark } from "@/components/Logo";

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

export function SiteFooter({ slug, note }: { slug?: string; /** A small line above the copyright, e.g. the roadmap note on About. */ note?: string } = {}) {
  const agendaHref = slug ? `/event/${slug}/agenda` : "/agenda";
  const scheduleHref = slug ? `/event/${slug}/schedule` : "/schedule";

  // The whole site, in three columns, on every page.
  const columns: { title: string; links: FooterLink[] }[] = [
    {
      title: "The Podcast Marathon",
      links: [
        { href: "/marathon", label: "Replay and lineup" },
        { href: "/marathon#podcasters", label: "Podcasters", external: true },
        { href: "/keepsake", label: "Keepsake magazine" },
        { href: scheduleHref, label: "Schedule" },
        { href: agendaHref, label: "Agenda" },
        { href: "/prepare", label: "Podcaster guide" },
        { href: "/sponsor", label: "Sponsors" },
      ],
    },
    {
      title: "Platform",
      links: [
        { href: "/features", label: "Features" },
        { href: "/discover", label: "Discovery" },
        { href: "/directory", label: "Directory" },
        { href: "/events", label: "Events" },
        { href: "/watchfloor", label: "Studio" },
        { href: "/pricing", label: "Pricing" },
        { href: "/platform", label: "Platform tour" },
        { href: "/about-us", label: "About Us" },
      ],
    },
    {
      title: "Help",
      links: [
        { href: "/faq", label: "FAQ" },
        { href: "/help", label: "Help centre" },
        { href: "/text-alerts", label: "Text alerts" },
        { href: "mailto:hello@militaryvoices.ai", label: "Contact", external: true },
        { href: "/host/dashboard", label: "Sign in" },
      ],
    },
  ];

  return (
    <footer className="text-white" style={{ backgroundColor: NAVY }} data-testid="site-footer">
      {/* pb-24 on phones: the last links scroll clear of the floating Ask Alex button. */}
      <div className="mx-auto max-w-6xl px-4 pb-24 pt-12 sm:px-6 sm:pb-12">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          {/* Always the dark-ground lockup: this band is navy in both themes,
              so the theme-swapping one puts near-black letters on navy. */}
          <div className="flex shrink-0 flex-col items-start gap-5">
            <LogoLockupOnDark className="h-12 w-auto" />
            {/* The badge is red and blue on white: it sits on its own white tile so it reads on navy. */}
            <img src="/veteran-owned.png" alt="Veteran-Owned Business, verified by the Texas Veterans Commission" width={215} height={220} loading="lazy" className="h-24 w-auto rounded-xl bg-white p-1.5" data-testid="veteran-owned-badge" />
          </div>
          <div className="grid grid-cols-2 gap-x-10 gap-y-8 sm:grid-cols-3">
            {columns.map((c) => (
              <nav key={c.title} aria-label={c.title}>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F0A71F]">{c.title}</p>
                <ul className="mt-3 flex flex-col gap-2 text-sm text-white/65">
                  {c.links.map((l) => (
                    <li key={l.label}>
                      {l.external ? (
                        <a href={l.href} className="transition-colors hover:text-white">{l.label}</a>
                      ) : (
                        <Link href={l.href} className="transition-colors hover:text-white">{l.label}</Link>
                      )}
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-white/15 pt-6 text-xs text-white/50 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p>© {new Date().getFullYear()} OHIOWA Management Group LLC, the company behind MilitaryVoices.io. All rights reserved.</p>
            {note && <p className="mt-1 text-white/60">{note}</p>}
          </div>
          <nav className="flex flex-wrap gap-x-5 gap-y-2">
            <Link href="/privacy" className="transition-colors hover:text-white">
              Privacy Policy
            </Link>
            <Link href="/terms" className="transition-colors hover:text-white">
              Terms &amp; Conditions
            </Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
