import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { ChevronLeft, ChevronRight } from "lucide-react";

/**
 * The home page's row of products (Andrew, 19 Dec: hero option A, "the Zoom-style row of product cards"): one card per
 * product, its 3D icon, its name, a picture of the real screen and one line. It swipes on a phone (the next card peeks),
 * scrolls with the keyboard (each card is a link, so Tab brings it into view, and the row itself takes the arrow keys),
 * and has arrows on a wide screen. Pictures are in /home, taken at 2x from house sample data, never a customer's show.
 */
export const PRODUCT_CARDS = [
  { name: "Studio", icon: "video", pic: "studio", href: "/help/studio", line: "Record and go live with guests, right from your browser." },
  { name: "Podcast", icon: "headphone", pic: "podcast", href: "/help/podcast", line: "Host your show free and send it to every podcast app." },
  { name: "Guests", icon: "handshake", pic: "guests", href: "/help/guests", line: "Invite a guest with one link. They need no account." },
  { name: "Pōstify", icon: "scissors", pic: "postify", href: "/help/postify", line: "Clips with captions, in the three shapes apps want." },
  { name: "Social", icon: "send", pic: "social", href: "/features", line: "Plan a week of posts on one calendar." },
  { name: "Library", icon: "folder", pic: "library", href: "/help/library", line: "Every recording and clip, kept in one place." },
  { name: "SmartLink", icon: "link", pic: "smartlink", href: "/help/smartlink", line: "One page for your show, your bio and your links." },
  { name: "Discovery", icon: "search", pic: "discovery", href: "/discover", line: "Find veteran creators, guests and sponsors." },
  { name: "Events", icon: "calendar", pic: "events", href: "/events", line: "Put on a live day for your community." },
] as const;

export function ProductCards() {
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: true });
  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const left = el.scrollLeft > 2, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
  }, []);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);
  const nudge = (dir: 1 | -1) => {
    const el = row.current;
    if (!el) return;
    const card = el.querySelector("[role=listitem]");
    el.scrollBy({ left: dir * ((card?.clientWidth ?? 292) + 18) * (el.clientWidth > 900 ? 2 : 1), behavior: "smooth" });
    window.setTimeout(measure, 450);
  };
  const arrow = "absolute top-[38%] z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[#0b1330] shadow-[0_8px_24px_rgba(0,0,0,0.35)] transition hover:bg-[#f2f4f8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F0A71F] md:flex";
  return (
    <div className="relative mx-auto max-w-[90rem]" data-testid="product-cards">
      <h2 className="sr-only">What you get</h2>
      {/* A list by role, not <ul>/<li>: the page's words for agents read each card's heading (with its link) and line. */}
      <div
        ref={row}
        role="list"
        onScroll={measure}
        tabIndex={0}
        aria-label="Products. Scroll sideways for more."
        className="flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-11 pt-1 outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-[#F0A71F] focus-visible:ring-inset sm:scroll-px-6 sm:gap-[18px] sm:px-6 lg:scroll-px-[6.5rem] lg:px-[6.5rem] [&::-webkit-scrollbar]:hidden"
      >
        {PRODUCT_CARDS.map((c) => (
          <div key={c.name} role="listitem" className="group relative w-[236px] shrink-0 snap-start overflow-hidden rounded-2xl bg-white text-[#0b1330] shadow-[0_10px_30px_rgba(10,30,80,0.12),0_0_0_1px_#e3e8f2] focus-within:ring-2 focus-within:ring-[#F0A71F] focus-within:ring-offset-2 focus-within:ring-offset-[#f1f4fa] dark:shadow-[0_14px_40px_rgba(0,0,0,0.35)] dark:ring-offset-[#030b1f] sm:w-[292px]" data-testid={`product-card-${c.pic}`}>
            <h3 className="flex items-center gap-[11px] px-3.5 pb-2.5 pt-[13px] text-[19px] font-semibold tracking-[-0.01em] sm:px-[18px] sm:pb-3 sm:pt-4 sm:text-[21px]">
              <img src={`/icons3d/${c.icon}.webp`} alt="" width={34} height={34} className="h-[30px] w-[30px] sm:h-[34px] sm:w-[34px]" />
              {/* The whole card is the link; the name carries it so the heading reads as one link. */}
              <Link href={c.href} className="outline-none after:absolute after:inset-0 after:content-['']">{c.name}</Link>
            </h3>
            <div className="h-[140px] overflow-hidden border-y border-[#e6e9f0] bg-[#eef1f7] sm:h-[176px]">
              <img src={`/home/${c.pic}.webp`} alt="" width={584} height={352} loading="lazy" decoding="async" className="h-full w-full object-cover object-left-top transition duration-300 group-hover:scale-[1.02]" />
            </div>
            <p className="min-h-[60px] px-3.5 pb-3.5 pt-2.5 text-[13.5px] leading-[1.35] text-[#3b4560] sm:min-h-[66px] sm:px-[18px] sm:pb-[18px] sm:pt-3 sm:text-[14.5px]">{c.line}</p>
          </div>
        ))}
      </div>
      {more.left && <button type="button" onClick={() => nudge(-1)} aria-label="Show earlier products" className={`${arrow} left-3 lg:left-12`} data-testid="product-cards-prev"><ChevronLeft className="h-5 w-5" /></button>}
      {more.right && <button type="button" onClick={() => nudge(1)} aria-label="Show more products" className={`${arrow} right-3 lg:right-12`} data-testid="product-cards-next"><ChevronRight className="h-5 w-5" /></button>}
    </div>
  );
}
