import { useToast } from "@/hooks/use-toast";
import { useAdminAuth } from "@/lib/admin-auth";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { showGuide } from "@/components/Guide";
import { useRadioSwitch } from "@/lib/radioSwitch";
import { useQuery } from "@tanstack/react-query";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { LogoLockup } from "@/components/Logo";
import { useTheme, type ThemeMode } from "@/lib/theme";
import { GetTheApp } from "@/components/GetTheApp";
import { AppWindow, LayoutDashboard, CalendarCheck, CalendarCog, Plus, Podcast, Clapperboard, Film, Upload, Globe, ChevronRight, ChevronDown, UserRound, CalendarDays, Link2, Users, Mail, MonitorPlay, Lock, LifeBuoy, Mic2, Compass, Wand2, ChevronsUpDown, LogOut, Library, Share2, Headphones, PanelLeftClose, PanelLeftOpen, Sun, Moon, Monitor, Check, MoreHorizontal, BadgeCheck, CalendarClock, CreditCard, Trash2, Video, Radio, Building2, Send, Inbox, SlidersHorizontal, Menu, Plane, Scissors, ExternalLink, UserSearch, BadgeDollarSign } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { NotificationsMenuItem } from "@/components/Notifications";
import { Link } from "wouter";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { GuideMenuItem, useGuideName } from "@/components/LoriGuide";
import { useSiteEditor } from "@/lib/siteEditor";

export type HostScreen = "dashboard" | "editProfile" | "events" | "integrations" | "promotion" | "greenroom" | "recordings" | "contacts" | "pro" | "cohost" | "analytics" | "postify" | "social" | "discovery" | "verified" | "podcast" | "page" | "billing" | "trash" | "studio" | "fans" | "myevents" | "organization" | "requests" | "opportunities" | "calendar" | "podcaststats" | "travel" | "clips" | "booking" | "guestcalendar" | "bookingpage" | "findguests" | "beguest" | "website";

interface Item {
  key: HostScreen;
  label: string;
  hint: string;
  icon: ComponentType<{ className?: string }>;
  badge?: number;
  /** A door that is not open yet: shown, greyed, and it opens the Pro page. */
  locked?: boolean;
  /** Part of a paid plan they don't have (Discovery on Growth): greyed, with an Upgrade tag; it still opens, to the upgrade screen. */
  upsell?: boolean;
  feature?: string;
  /** A page rather than a screen: the help hub. */
  href?: string;
  /** A small word after the label, e.g. "Beta". */
  tag?: string;
  /** What this door is doing right now, in a coloured chip (the Radio booth: Opens 6:00 am, Open now, On air). */
  status?: { text: string; tone: "green" | "red" | "gold" };
  /** Not built yet: a click says when, and goes nowhere. */
  soon?: string;
  /** A line under the one above it, indented, inside that one's dropdown (Pōstify, then Clips). */
  sub?: boolean;
  /** A heading line for the subs under it (Guests): it opens and closes them and is never lit itself; the rail leaves it out. */
  parent?: boolean;
  /** Room on the right of its line for its dropdown's chevron. */
  chev?: boolean;
}

/** An item and the lines under it (its dropdown). */
type Nest = { it: Item; subs: Item[] };
/** Each sub joins the item above it. */
function nest(items: Item[]): Nest[] {
  const out: Nest[] = [];
  for (const it of items) { if (it.sub && out.length) out[out.length - 1].subs.push(it); else out.push({ it, subs: [] }); }
  return out;
}
/** What a dropdown is remembered by: Guests, Studios, Pōstify. */
const nestId = (it: Item) => (it.parent ? "guests" : it.key);

/**
 * The podcaster's nav, down the left — the same shape as the admin's.
 *
 * Six tabs across the top was already a row you hunt, and a seventh
 * (Contacts) and three doors that are not open yet (Pro) would not have fit.
 * A column has room for group headings, every item keeps its x-position, and
 * a locked item can sit in it honestly: greyed, with a lock, going to a page
 * that shows what is behind it. On a phone it is a scrolling strip.
 */
export function HostNav({
  screen,
  eventsCount,
  opportunities,
  discoveryLocked,
  verifiedLocked,
  hidden,
  contactsCount,
  pathFor,
  onGo,
  feature,
  proOpen = false,
  cohostHours = 0,
  account,
  admin,
  collapsed = false,
  onToggle,
  credits,
  create,
  path = "podcaster",
  hostsShow = false,
}: {
  /** + Create, at the top of the column: wraps the trigger in the Dashboard's Create menu. */
  create?: (trigger: React.ReactElement) => ReactNode;
  /** Their credit balance: the column's version and the rail's. */
  credits?: { column: ReactNode; rail: ReactNode };
  /** Folded to a rail of icons (names on hover), with the button that opens it again. */
  collapsed?: boolean;
  onToggle?: () => void;
  /** The admin's Back to admin / View as, under the mark (only ever passed for an admin). */
  admin?: ReactNode;
  /** The person, at the foot of the column: where Profile and Sign out live, as in most apps.
   *  `admin` is the admin's own items (Back to admin, View as), at the top of that menu. */
  account?: { name: string; email: string; photo: string; onSignOut: () => void; admin?: ReactNode };
  screen: HostScreen;
  /** Hours they hold at the desk as co-host; the door shows when there are any. */
  cohostHours?: number;
  eventsCount: number;
  contactsCount: number;
  pathFor: (s: HostScreen) => string;
  onGo: (s: HostScreen, feature?: string) => void;
  /** Which Pro door is open, when the Pro page is the screen. */
  feature?: string;
  /** Whether the Pro doors open at all. They are shown to everyone and open
   *  only for the organisers' own account until the previews are worth it. */
  proOpen?: boolean;
  /** Which of the three paths they came in on: an event planner's events lead. */
  path?: "podcaster" | "creator" | "planner" | "brand";
  /** They have a show we host: a planner with one gets the podcaster's Travel and events count too (PM, 7 Dec: Riccoh). */
  hostsShow?: boolean;
  /** Brands' requests waiting for an answer, shown on Opportunities. */
  opportunities?: number;
  /** On the free plan as a creator: Discovery and Verified creators show Upgrade. */
  discoveryLocked?: boolean;
  verifiedLocked?: boolean;
  /** Screens set aside for this account for now (lib/hiddenScreens.ts): no line in the column, the rail or the phone's More. */
  hidden?: ReadonlySet<string>;
}) {
  const { toast } = useToast();
  // Admins get into the studio now (to run the Marathon and test it); everyone else sees Oct 5.
  // Not when an admin is looking at a customer's account (View as): the customer's own menu, with no shortcut into the admin studio.
  const { isAuthenticated: adminSignedIn, admin: adminMe } = useAdminAuth();
  const viewingAsOther = !!adminMe?.email && !!account?.email && adminMe.email.trim().toLowerCase() !== account.email.trim().toLowerCase();
  const isAdmin = adminSignedIn && !viewingAsOther;
  // The console in the creator's menu: platform admins only (Andrew, 30 Nov: "platform admin only"). An event admin or a
  // studio host on an event reaches it from the event or production page, as before; the console's own checks are unchanged.
  const me = adminMe as { studioHost?: boolean; eventAdmin?: boolean } | null;
  const consoleOn = isAdmin && !me?.studioHost && !me?.eventAdmin;
  /** Doors that are pages of their own rather than dashboard screens. */
  const pageHref = (it: Item): string | undefined => it.feature === "studio" ? "/admin/studio" : undefined;
  const guideName = useGuideName();
  const helpHint = guideName === "Alex" ? "Search the help articles, or ask Alex, our assistant" : `Search the help articles, or ask ${guideName}, your AI guide`;
  const brand = path === "brand";
  // Someone with a show we host is a podcaster for the menu, whatever their sign-up interests say (PM, 7 Dec: Riccoh came
  // in as a planner and lost Travel). A planner keeps My events at the top, which is the same screen as Events, so it carries
  // the events count rather than a second link. Interests never change.
  const planner = path === "planner";
  const podcasting = !planner || hostsShow;
  // A brand's menu (7 Oct): finding creators and its team, none of the making-content tools.
  const brandGroups: { title: string; items: Item[] }[] = [
    {
      title: "Your brand",
      items: [
        { key: "dashboard", label: "Home", hint: "Your saved creators, your team and what's next", icon: LayoutDashboard },
        { key: "discovery", label: "Find creators", hint: "Search military and veteran creators: reach, audience and engagement on every profile", icon: Compass },
        { key: "requests", label: "Requests", hint: "What you've asked creators for, their answers and rates, and your threads", icon: Send },
        { key: "verified", label: "Verified creators", hint: "Creators who've been on a MilitaryVoices event lineup", icon: BadgeCheck },
        { key: "organization", label: "Your team", hint: "Your company's account: invite the people you work with; lists are shared", icon: Building2 },
      ],
    },
    { title: "Help", items: [{ key: "dashboard", label: "Help", hint: helpHint, icon: LifeBuoy, href: "/help" }] },
  ];
  // MilitaryVoices Radio booth joins the menu once they've booked (not as a button on pages, Andrew 20 Oct):
  // their next time's booth, which opens an hour before it.
  // Website shows only for accounts the editor is open to (the server answers 404 for the rest).
  const siteEditor = useSiteEditor(!brand);
  const dx = useQuery<{ bookings: { id: number; startAtUtc: string; endAtUtc: string }[] }>({ queryKey: ["/api/dx/mine"], retry: false, staleTime: 60_000 });
  const [tick, setTick] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setTick(Date.now()), 30_000); return () => clearInterval(t); }, []);
  // Not while Radio is on a break (Andrew, 14 Dec).
  const radioOn = useRadioSwitch() === "on";
  const nextBooth = (radioOn ? dx.data?.bookings ?? [] : []).filter((b) => Date.parse(b.endAtUtc) + 10 * 60_000 > tick).sort((a, b) => Date.parse(a.startAtUtc) - Date.parse(b.startAtUtc))[0];
  // What the booth is doing: opens an hour before the time, is on air through the slot, then nothing.
  const boothStatus: Item["status"] = nextBooth ? (() => {
    const start = Date.parse(nextBooth.startAtUtc), end = Date.parse(nextBooth.endAtUtc), opens = start - 60 * 60_000;
    if (tick >= start && tick < end) return { text: "On air", tone: "red" as const };
    if (tick >= opens && tick < start) return { text: "Open now", tone: "green" as const };
    if (tick < opens) {
      const sameDay = new Date(opens).toLocaleDateString("en-US", { timeZone: "America/New_York" }) === new Date(tick).toLocaleDateString("en-US", { timeZone: "America/New_York" });
      const when = new Date(opens).toLocaleString("en-US", { timeZone: "America/New_York", ...(sameDay ? {} : { weekday: "short" }), hour: "numeric", minute: "2-digit" });
      return { text: `Opens ${when}`, tone: "gold" as const };
    }
    return undefined;
  })() : undefined;
  // The first time someone with a booking comes back to the dashboard (after the home tour): point at the booth, once.
  useEffect(() => {
    if (!nextBooth) return;
    let seen = false, toured = false;
    try { seen = localStorage.getItem("mv_guide_booth") === "1"; toured = localStorage.getItem("mv_tour_home") === "1"; } catch { /* private window: show it */ }
    if (seen || !toured) return;
    const t = window.setTimeout(() => {
      try { localStorage.setItem("mv_guide_booth", "1"); } catch { /* fine */ }
      showGuide([{ at: [{ sel: 'a[data-nav-label="Radio"]', text: "Your Radio show is here. It opens an hour before your time." }] }]);
    }, 1500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!nextBooth]);
  // `bare`: no heading and no folding, just a line above (the top two sections, Andrew 22 Dec).
  const allGroups: { title: string; items: Item[]; bare?: boolean }[] = brand ? brandGroups : [
    // Most-used first. Promotion lives inside Events (it's about an event);
    // Profile lives in the account card at the foot; Integrations is in both.
    // An event planner's own events lead their column; everyone else can run one too.
    ...(path === "planner"
      ? [{ title: "Your events", items: [
          { key: "myevents" as const, label: "My events", hint: "Create your event, share it, then run it from the studio. It goes live right away", icon: CalendarDays, badge: (hostsShow && eventsCount) || undefined },
          { key: "organization" as const, label: "Organization", hint: "Your organizer account and your team: everyone on it can run your events", icon: Building2 },
        ] }]
      : []),
    // Two sections at the top (Andrew via PM, 22 Dec: "seperate Dashboard, Smartlink, and Website as the top section; then
    // Studios, podcasts, guests, and make a drop down for the sub items, also add Booking Page Setting to that sub list").
    {
      title: path === "planner" ? "Your profile" : path === "creator" ? "Your content" : "Your show",
      bare: true,
      items: [
        { key: "dashboard", label: "Dashboard", hint: "Your home base: your events, your audience and what to do next", icon: LayoutDashboard },
        { key: "page", label: "Social Bio Link", hint: "Your Social Bio Link at militaryvoices.io/you: your podcast, links, messages from listeners, and a media kit for brands", icon: Globe },
        // Website (21 Dec 2026, Andrew via PM: "Podcast Website"): the podcast website editor, under SmartLink. Only where it's open.
        ...(siteEditor.data ? [{ key: "website" as const, label: "Website", hint: "Your podcast website: pick a look, edit your words and colors, then publish", icon: AppWindow }] : []),
        ...(nextBooth ? [{ key: "dashboard" as const, label: "Radio", hint: "Your MilitaryVoices Radio show: it opens an hour before your time", icon: Radio, href: `/booth/${nextBooth.id}`, status: boothStatus }] : []),
        ...(cohostHours > 0 ? [{ key: "cohost" as const, label: "Co-host dashboard", hint: `The ${cohostHours} ${cohostHours === 1 ? "hour" : "hours"} you're co-hosting at the desk, and who's on with you`, icon: Mic2 }] : []),
      ],
    },
    {
      title: "Make",
      bare: true,
      items: [
        // The new nav (Andrew, 18 Dec 2026: "Yes, build it"): Studios above Podcast, the guest jobs in their own group,
        // podcast stats as the Podcast screen's Analytics tab.
        // Studio is the Room for every creator (20 Nov 2026, Andrew): the one we're making StreamYard-like, on every plan.
        { key: "studio", label: "Studios", hint: "Your studios: open one to record or go live, or start one from a template. Your guest link and connections are here too.", icon: MonitorPlay },
        // The producer console (Radio and events) only for the people who run it: admins and studio hosts on a real event.
        ...(consoleOn ? [{ key: "pro" as const, feature: "studio", label: "Studio console", hint: "The producer console for Radio and events: scenes, run of show and lower thirds", icon: SlidersHorizontal, sub: true }] : []),
        { key: "podcast", label: "Podcast", hint: "Host your show: episodes, settings, your directory listings and your downloads", icon: Podcast },
        { key: "booking", label: "Guests", hint: "Invite a guest, set up your booking page, find guests, or be a guest on other shows", icon: Users, parent: true },
        { key: "booking", label: "Invite a guest", hint: "Send an invite, with your booking page so they pick a time", icon: CalendarCheck, sub: true },
        // Everyone invited or booked, in one list (Andrew via PM, 24 Dec: "another nav under Guest… It's Guest Calendar").
        { key: "guestcalendar", label: "Guest calendar", hint: "Who's coming up and who's been on, with their answers and guest brief", icon: CalendarDays, sub: true },
        // Booking page under Guests, next to Invite a guest (Andrew via PM, 22 Dec: "Add Booking Page settings to under Guests").
        { key: "bookingpage", label: "Booking page", hint: "Connect your calendar, turn your booking page on, and set your hours", icon: CalendarCog, sub: true },
        { key: "findguests", label: "Find guests", hint: "Search people who have been guests on podcasts, the most-booked first", icon: UserSearch, sub: true },
        { key: "beguest", label: "Be a guest", hint: "Find shows that take guests in your field, and send a pitch", icon: Mic2, sub: true },
        { key: "recordings", label: "Library", hint: "Every episode in one place: studio recordings, uploads, Zoom calls and cleaned-up versions", icon: Library },
      ],
    },
    {
      title: "Social media",
      items: [
        { key: "postify", label: "Pōstify", hint: "Create short clips from your video podcast, and clean up the full episode", icon: Wand2 },
        // Clips under Pōstify (Andrew, 26 Nov); no more Beta or New tags, Upgrade stays.
        { key: "clips", label: "Clips", hint: "Every clip Pōstify made from your recordings: post, trim or retitle one", icon: Scissors, sub: true },
        // "Social media post" (Andrew via PM, 22 Dec: "let's change 'social' to 'Social media post'"); the route stays /social.
        { key: "social", label: "Social media post", hint: "Post your clips and episodes to all your social accounts, and see what's queued", icon: Share2 },
        { key: "calendar", label: "Calendar", hint: "Your week of posts: drag to move one, and fill the open slots", icon: CalendarClock },
        { key: "analytics", label: "Rate card", hint: "Your audience as sponsors see it, and how your posts did", icon: BadgeDollarSign },
      ],
    },
    // Events and Travel get their own section (Andrew, 18 Dec: "events and travel should not go under social").
    {
      title: hidden?.has("travel") ? "Events" : "Events & travel",
      items: [
        ...(path !== "planner" ? [{ key: "myevents" as const, label: "Events", hint: "The events you're in, and your own: create one, build your page and lineup, and run it from our studio", icon: CalendarDays, badge: eventsCount || undefined }] : []),
        // Travel (Andrew, 26 Nov: "ok. build it"): conferences and speaking trips sit beside Events.
        ...(podcasting ? [{ key: "travel" as const, label: "Travel", hint: "Flights for a trip with your military or veteran perk on each one, and we call the airlines whose military fare is phone-only", icon: Plane }] : []),
      ],
    },
    {
      title: "Audience",
      items: [
        { key: "fans", label: "Email", hint: "Write to everyone who signed up on your Social Bio Link: blocks, live preview, schedule, opens and clicks", icon: Mail },
        { key: "discovery", label: "Search profiles", hint: discoveryLocked ? "Search military and veteran creators to find guests, partners and sponsors. Included with Pro, or a $50 a month add-on on Scale." : "Search military and veteran creators to find guests, partners and sponsors", icon: Compass, ...(discoveryLocked ? { upsell: true, tag: "Upgrade" } : {}) },
        { key: "verified", label: "Creator directory", hint: discoveryLocked ? "Creators who've been on a MilitaryVoices event lineup, to invite as guests or collaborators. $10 a month, or included with Pro and Discovery Pro." : verifiedLocked ? "Creators who've been on a MilitaryVoices event lineup. $10 a month, or included with Pro and Discovery Pro." : "Creators who've been on a MilitaryVoices event lineup", icon: BadgeCheck, ...(discoveryLocked || verifiedLocked ? { upsell: true, tag: "Upgrade" } : {}) },
        ...(contactsCount > 0 ? [{ key: "contacts" as const, label: "Contacts", hint: `${contactsCount} ${contactsCount === 1 ? "person wants" : "people want"} to hear from you`, icon: Users }] : []),
      ],
    },
    {
      title: "Help",
      items: [
        { key: "dashboard", label: "Help", hint: helpHint, icon: LifeBuoy, href: "/help" },
      ],
    },
  ];

  // A heading with nothing left under it goes too.
  const groups = allGroups.map((g) => ({ ...g, items: g.items.filter((it) => !hidden?.has(it.key)) })).filter((g) => g.items.length);

  // Only with a slot still to come (8 Oct: it offered "Join the studio for your slot" after the event).
  const greenRoomItem: Item = { key: "greenroom", label: "Green room", hint: "Join the studio for your slot, and check your camera and mic first", icon: Headphones };
  const accountItems: Item[] = [
    { key: "editProfile", label: "Profile", hint: "Your photo, bio and service details that listeners and sponsors see", icon: UserRound },
    // A brand, agency or organizer they're on the team of (planners have it under Your events).
    ...(path !== "planner" && !brand ? [{ key: "organization" as const, label: "Organization", hint: "A brand, agency or event organizer you work for, and its team", icon: Building2 }] : []),
  ];

  const [closed, setClosed] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("mv_nav_folded") || "[]"); } catch { return []; } });
  const fold = (t: string) => setClosed((c) => { const n = c.includes(t) ? c.filter((x) => x !== t) : [...c, t]; try { localStorage.setItem("mv_nav_folded", JSON.stringify(n)); } catch { /* fine */ } return n; });
  // Dropdowns (Andrew via PM, 22 Dec): an item with lines under it (Guests, Studios, Pōstify) opens and closes them with its
  // chevron. Open when you're on one of its screens; otherwise as they last left it (closed at first). Phone's More too.
  const [openSubs, setOpenSubs] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem("mv_nav_open") || "{}"); } catch { return {}; } });
  const setSub = (id: string, v: boolean) => setOpenSubs((o) => { const n = { ...o, [id]: v }; try { localStorage.setItem("mv_nav_open", JSON.stringify(n)); } catch { /* fine */ } return n; });
  const allNests = groups.flatMap((g) => nest(g.items));
  // Arriving on a screen inside a closed dropdown opens it, so the page you're on is always in view.
  useEffect(() => {
    const n = allNests.find((x) => x.subs.some((it) => it.key === screen && !it.feature));
    if (n && !openSubs[nestId(n.it)]) setSub(nestId(n.it), true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);
  const isOpen = (n: Nest) => openSubs[nestId(n.it)] ?? n.subs.some((it) => it.key === screen && !it.feature);

  const rawLink = (it: Item, compact: boolean) => {
    const Icon = it.icon;
    if (it.href) {
      // Help opens in a new tab, so the dashboard they were on stays put (Andrew, 30 Nov).
      const newTab = it.href === "/help";
      const L = newTab ? "a" : Link;
      return (
        <L
          key={`href-${it.href}`}
          href={it.href}
          {...(newTab ? { target: "_blank", rel: "noopener" } : {})}
          className={compact
            ? "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#053877]/[0.06] px-3 py-1.5 text-sm font-medium text-foreground"
            : "flex items-center gap-3 rounded-full px-4 py-2 text-left text-foreground/80 transition-colors hover:bg-muted hover:text-foreground"}
          data-testid={`nav-host-${it.label === "Radio" ? "booth" : "help"}`}
          data-nav-label={it.label}
        >
          <Icon className={`h-4 w-4 shrink-0 ${compact ? "text-[#053877]" : "text-muted-foreground"}`} />
          <span className="flex min-w-0 flex-1 items-center gap-2 text-[14px] font-medium">
            {it.label}
            {newTab && <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="(opens in a new tab)" />}
            {it.status && (
              <span className={`rounded-full px-2 py-px text-[11px] font-bold leading-4 ${it.status.tone === "red" ? "bg-[#ED1C24] text-white" : it.status.tone === "green" ? "bg-[#16a34a] text-white" : "bg-[#F0A71F]/25 text-[#8a5a00] dark:text-[#F0A71F]"}`} data-testid="booth-status-chip">{it.status.text}</span>
            )}
          </span>
        </L>
      );
    }
    const adminThrough = isAdmin && !!it.soon;
    const active = it.soon && !adminThrough ? false : it.locked ? screen === "pro" && (feature ?? "campaigns") === it.feature : !it.parent && (screen === it.key || (it.key === "myevents" && (screen === "events" || screen === "promotion" || (screen === "greenroom" && !compact))));
    const inert = !!it.locked && !proOpen;
    return (
      <a
        key={`${it.key}-${it.feature ?? ""}${it.parent ? "-head" : ""}`}
        href={pageHref(it) ?? (adminThrough ? pathFor(it.key) : inert || it.soon ? undefined : it.locked ? `${pathFor("pro")}#${it.feature}` : pathFor(it.key))}
        aria-disabled={inert || undefined}
        onClick={(e) => {
          if (pageHref(it)) return; // a page of its own (the Room, the console): the link takes them there
          if (it.soon && !adminThrough) { e.preventDefault(); toast({ title: it.soon, description: "Opening on National Military Podcast Day. Until then, you can still upload episodes to your Library and make clips in Pōstify." }); return; }
          if (inert) { e.preventDefault(); return; }
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          onGo(it.key, it.feature);
        }}
        aria-current={active ? "page" : undefined}
        className={
          compact
            ? `flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium ${
                active ? "bg-[#053877] text-white" : it.locked || it.upsell ? "bg-muted text-muted-foreground" : "bg-[#053877]/[0.06] text-foreground"
              }`
            : `relative flex items-center gap-3 rounded-full ${it.sub ? "pl-10 pr-4 py-1.5" : it.chev ? "pl-4 pr-10 py-2" : "px-4 py-2"} text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#053877]/30 ${
                active
                  ? "bg-[#053877]/[0.12] font-semibold text-[#053877] dark:bg-white/[0.14] dark:text-white"
                  : it.upsell
                    ? "text-muted-foreground/80 hover:bg-muted"
                    : it.locked
                    ? `text-muted-foreground ${proOpen ? "hover:bg-muted" : "cursor-default"}`
                    : "text-foreground/75 hover:bg-muted hover:text-foreground"
              }`
        }
        data-testid={`nav-host-${it.parent ? "guests" : it.key}${it.feature ? `-${it.feature}` : ""}`}
      >
        <Icon className={`h-4 w-4 shrink-0 ${compact ? (active ? "text-white" : it.locked ? "text-muted-foreground/70" : "text-[#053877]") : active ? "text-[#053877] dark:text-white" : "text-muted-foreground"}`} />
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[14px] font-medium">
          {it.label}
          {it.badge != null && (
            <span className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[11px] font-bold leading-none ${compact ? (active ? "bg-white text-[#053877]" : "bg-[#053877] text-white") : "bg-[#F0A71F] text-[#1a1200]"}`} data-testid="badge-host-events-count">
              {it.badge}
            </span>
          )}
          {it.tag && (
            <span className={`ml-auto rounded-full px-1.5 py-px text-[10px] font-semibold leading-4 ${it.locked ? "bg-muted text-muted-foreground" : "bg-[#F0A71F]/20 text-[#8a5a00] dark:text-[#F0A71F]"}`}>{it.tag}</span>
          )}
          {it.locked && compact && <Lock className="h-3 w-3 opacity-60" />}
        </span>
      </a>
    );
  };
  // The hint on hover, as the app's own tooltip to the right (the browser's grey title box read as broken).
  const link = (it: Item, compact: boolean) => {
    const el = rawLink(it, compact);
    if (compact) return el;
    const tip = !!it.locked && !proOpen ? "Coming soon" : it.hint;
    return (
      <Tooltip key={`tip-${it.key}-${it.feature ?? it.href ?? ""}${it.parent ? "-head" : ""}`} delayDuration={350}>
        <TooltipTrigger asChild>{el}</TooltipTrigger>
        <TooltipContent side="right" sideOffset={10} className="max-w-[16rem] text-balance text-xs">{tip}</TooltipContent>
      </Tooltip>
    );
  };

  // A group's lines in the column, each dropdown with its chevron and its lines under it.
  const nested = (items: Item[]) => nest(items).map((n) => {
    if (!n.subs.length) return link(n.it, false);
    const id = nestId(n.it);
    const open = isOpen(n);
    const panel = `nav-sub-${id}`;
    const Icon = n.it.icon;
    const chevron = <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "" : "-rotate-90"}`} aria-hidden />;
    return (
      <div key={`nest-${id}`} className="flex flex-col gap-0.5">
        {n.it.parent ? (
          // Guests is only a heading: the whole line opens and closes it.
          <button type="button" onClick={() => setSub(id, !open)} aria-expanded={open} aria-controls={panel} className="flex items-center gap-3 rounded-full px-4 py-2 text-left text-foreground/75 outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-[#053877]/30" data-testid={`nav-host-${id}`}>
            <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 text-[14px] font-medium">{n.it.label}</span>
            {chevron}
          </button>
        ) : (
          // Studios and Pōstify are pages: the name opens the page, the chevron opens the lines under it.
          <div className="relative">
            {link({ ...n.it, chev: true }, false)}
            <button type="button" onClick={() => setSub(id, !open)} aria-expanded={open} aria-controls={panel} aria-label={`${open ? "Hide" : "Show"} ${n.subs.map((s) => s.label).join(", ")}`} className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full outline-none hover:bg-black/[0.06] focus-visible:ring-2 focus-visible:ring-[#053877]/30 dark:hover:bg-white/10" data-testid={`nav-toggle-${id}`}>
              {chevron}
            </button>
          </div>
        )}
        <div id={panel} className={`${open ? "flex" : "hidden"} flex-col gap-0.5`}>{n.subs.map((s) => link(s, false))}</div>
      </div>
    );
  });
  // The phone's More: the same dropdowns. A line whose item is a tab of its own (Pōstify) stands alone.
  const phoneItems = groups.flatMap((g) => g.items).map((it) => { const page = pageHref(it); return page ? { ...it, href: page } : it; }).flatMap((it) => (it.key === "myevents" && podcasting ? (eventsCount ? [it, greenRoomItem] : [it]) : [it]));
  const onPhone = (it: Item) => !it.soon && (!!it.href || !PHONE_TABS.some((t) => t.key === it.key));
  const moreNests: Nest[] = nest(phoneItems).flatMap((n) => {
    const subs = n.subs.filter(onPhone);
    if (n.it.parent) return subs.length ? [{ it: n.it, subs }] : [];
    if (onPhone(n.it)) return [{ it: n.it, subs }];
    return subs.map((it) => ({ it: { ...it, sub: false }, subs: [] }));
  });

  // The account menu: the admin's way back and View as first (only for an admin), then the person's own.
  const accountMenu = (side: "top" | "right") => account && <AccountMenuContent account={account} onGo={onGo} side={side} />;
  const avatar = (size: string) => account && (account.photo ? (
    <img src={account.photo} alt="" className={`${size} shrink-0 rounded-full object-cover ring-1 ring-border`} />
  ) : (
    <span className={`flex ${size} shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold text-foreground`}>{account.name.trim().charAt(0).toUpperCase()}</span>
  ));

  return (
    <>
      {/* Phone: a tab bar at the bottom, as phone apps have it. The four things
          used most, and More for the rest (a sheet from the bottom). */}
      <PhoneTabs
        screen={screen}
        onGo={onGo}
        pathFor={pathFor}
        more={moreNests}
        isOpen={isOpen}
        onToggle={(n) => setSub(nestId(n.it), !isOpen(n))}
        badge={eventsCount}
        proOpen={proOpen}
      />
      {/* Desktop, folded: a rail of the same icons, names on hover, and the button that opens it. */}
      {collapsed ? (
        <nav key="rail" className="sticky top-0 hidden h-screen self-start overflow-y-auto border-r border-border bg-card lg:block" aria-label="Dashboard sections">
          <div className="flex min-h-full w-[72px] flex-col items-center gap-1 py-3">
            {/* The menu button heads the rail now there's no bar across the top (23 Nov). */}
            {onToggle && <div className="mb-1 border-b border-border pb-1"><RailButton tip="Expand menu" onClick={onToggle} testid="nav-toggle"><Menu className="h-5 w-5" /></RailButton></div>}
            {groups.flatMap((g) => g.items).filter((it) => !it.parent).map((it) => {
              const Icon = it.icon;
              const active = screen === it.key || (it.key === "myevents" && (screen === "events" || screen === "promotion" || screen === "greenroom"));
              return (
                <RailButton key={`r-${it.key}-${it.feature ?? ""}-${it.href ?? ""}`} tip={it.label} active={active} href={it.href} onClick={it.href ? undefined : () => { if (it.soon && !isAdmin) { toast({ title: it.soon }); return; } const page = pageHref(it); if (page) { window.location.href = page; return; } onGo(it.key, it.feature); }} testid={`nav-rail-${it.key}`}>
                  <Icon className="h-5 w-5" />
                </RailButton>
              );
            })}
          </div>
        </nav>
      ) : (
      /* Desktop: the column. Keyed apart from the rail: sharing DOM left a rail icon behind in it. */
      <nav key="column" className="sticky top-0 hidden h-screen self-start overflow-y-auto border-r border-border bg-card lg:block" aria-label="Dashboard sections">
        {/* Like Search Console: flush to the edge, no card; what you're working on at the top; the page you're on as a pill. */}
        <div className="flex min-h-full flex-col px-3 py-3">
          {/* The menu button beside the show card: no bar across the top any more (Andrew, 23 Nov). */}
          <div className="mb-3 flex items-center gap-1.5">
            {onToggle && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button type="button" onClick={onToggle} aria-label="Collapse menu" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-foreground/70 hover:bg-muted hover:text-foreground" data-testid="nav-toggle"><Menu className="h-5 w-5" /></button>
                </TooltipTrigger>
                <TooltipContent side="right" className="text-xs">Collapse menu</TooltipContent>
              </Tooltip>
            )}
            {account && !brand && (
              <a
                href={pathFor("page")}
                onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); onGo("page"); }}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl border border-border px-3 py-2.5 transition-colors hover:bg-muted"
                data-testid="nav-show"
              >
                {avatar("h-8 w-8")}
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block truncate text-sm font-semibold text-foreground">{account.name}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">Your Social Bio Link</span>
                </span>
              </a>
            )}
          </div>
          {admin && <div className="mb-1 px-1">{admin}</div>}
          {groups.filter((g) => g.title !== "Coming soon" && g.title !== "Help").map((g, i) => {
            const foldable = !g.bare;
            const folded = foldable && closed.includes(g.title);
            return (
              <div key={g.title} className={i ? "mt-2 border-t border-border pt-2" : ""}>
                {foldable && (
                  <button type="button" onClick={() => fold(g.title)} aria-expanded={!folded} className="flex w-full items-center justify-between rounded-full px-4 py-1.5 text-left text-[13px] font-medium text-foreground/80 hover:bg-muted" data-testid={`nav-group-${g.title.toLowerCase()}`}>
                    {g.title} <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${folded ? "-rotate-90" : ""}`} />
                  </button>
                )}
                {!folded && <div className="flex flex-col gap-0.5">{nested(g.items)}</div>}
              </div>
            );
          })}
          <div className="mt-auto border-t border-border pt-2">
            <div className="flex flex-col gap-0.5">
              {groups.filter((g) => g.title === "Coming soon" || g.title === "Help").flatMap((g) => g.items).map((it) => link(it, false))}
              <GetTheApp variant="navLight" />
            </div>
            <p className="px-4 pb-1 pt-3 text-xs text-muted-foreground"><a href="/privacy" className="hover:text-foreground">Privacy</a><span className="mx-2">·</span><a href="/terms" className="hover:text-foreground">Terms</a></p>
          </div>
        </div>
      </nav>
      )}
    </>
  );
}

const PHONE_TABS: { key: HostScreen; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { key: "dashboard", label: "Home", icon: LayoutDashboard },
  { key: "recordings", label: "Library", icon: Library },
  { key: "postify", label: "Pōstify", icon: Wand2 },
  { key: "social", label: "Social", icon: Share2 },
];

/** The phone's tab bar, fixed to the bottom above the home indicator, and its More sheet. */
function PhoneTabs({ screen, onGo, pathFor, more, isOpen, onToggle, badge, proOpen }: { screen: HostScreen; onGo: (s: HostScreen, feature?: string) => void; pathFor: (s: HostScreen) => string; more: Nest[]; isOpen: (n: Nest) => boolean; onToggle: (n: Nest) => void; badge: number; proOpen: boolean }) {
  const [open, setOpen] = useState(false);
  const inTabs = PHONE_TABS.some((t) => t.key === screen);
  const tab = (active: boolean) => `flex flex-col items-center justify-center gap-0.5 py-2 text-[10.5px] font-semibold ${active ? "text-[#F0A71F]" : "text-white/70"}`;
  return (
    <>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#04102b] pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Dashboard sections" data-testid="phone-tabs">
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {PHONE_TABS.map((t) => (
            <a key={t.key} href={pathFor(t.key)} onClick={(e) => { e.preventDefault(); onGo(t.key); }} aria-current={screen === t.key ? "page" : undefined} className={tab(screen === t.key)} data-testid={`phone-tab-${t.key}`}>
              <t.icon className="h-5 w-5" /> {t.label}
            </a>
          ))}
          <button type="button" onClick={() => setOpen(true)} className={`relative ${tab(!inTabs)}`} data-testid="phone-tab-more">
            <MoreHorizontal className="h-5 w-5" /> More
            {badge > 0 && <span className="absolute right-[calc(50%-18px)] top-1.5 h-2 w-2 rounded-full bg-[#F0A71F]" aria-hidden />}
          </button>
        </div>
      </nav>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="max-h-[80vh] overflow-y-auto rounded-t-2xl px-3 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-5">
          <SheetTitle className="px-2 text-base">More</SheetTitle>
          <div className="mt-2 grid grid-cols-1 gap-0.5">
            {more.map((n) => {
              const row = (it: Item, extra = "") => {
                const inert = !!it.locked && !proOpen;
                const go = () => { if (inert) return; setOpen(false); if (it.href) window.location.href = it.href; else onGo(it.key, it.feature); };
                return (
                  <button key={`${it.key}-${it.feature ?? it.href ?? ""}`} type="button" onClick={go} disabled={inert} className={`flex items-center gap-3 rounded-xl px-3 py-3 text-left ${screen === it.key ? "bg-[#053877]/[0.08]" : "hover:bg-muted"} disabled:opacity-50 ${extra}`} data-testid={`phone-more-${it.key}${it.feature ? `-${it.feature}` : ""}`}>
                    <it.icon className="h-5 w-5 shrink-0 text-[#053877] dark:text-[#8fb5e8]" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-[15px] font-medium">{it.label}{it.badge != null && <span className="rounded-full bg-[#F0A71F] px-1.5 text-[11px] font-bold text-[#1a1200]">{it.badge}</span>}{it.locked && <Lock className="h-3.5 w-3.5 opacity-60" />}</span>
                      <span className="line-clamp-2 block text-xs text-muted-foreground [text-wrap:pretty]">{inert ? "Coming soon" : it.hint}</span>
                    </span>
                  </button>
                );
              };
              if (!n.subs.length) return row(n.it);
              const id = nestId(n.it);
              const open = isOpen(n);
              const chevron = <ChevronDown className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform ${open ? "" : "-rotate-90"}`} aria-hidden />;
              return (
                <div key={`more-${id}`} className="flex flex-col gap-0.5">
                  {n.it.parent ? (
                    <button type="button" onClick={() => onToggle(n)} aria-expanded={open} aria-controls={`more-sub-${id}`} className="flex items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-muted" data-testid={`phone-more-${id}`}>
                      <n.it.icon className="h-5 w-5 shrink-0 text-[#053877] dark:text-[#8fb5e8]" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-medium">{n.it.label}</span>
                        <span className="line-clamp-2 block text-xs text-muted-foreground [text-wrap:pretty]">{n.it.hint}</span>
                      </span>
                      {chevron}
                    </button>
                  ) : (
                    <div className="flex items-center">
                      {row(n.it, "min-w-0 flex-1")}
                      <button type="button" onClick={() => onToggle(n)} aria-expanded={open} aria-controls={`more-sub-${id}`} aria-label={`${open ? "Hide" : "Show"} ${n.subs.map((s) => s.label).join(", ")}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-muted" data-testid={`phone-toggle-${id}`}>{chevron}</button>
                    </div>
                  )}
                  <div id={`more-sub-${id}`} className={`${open ? "flex" : "hidden"} flex-col gap-0.5 pl-6`}>{n.subs.map((it) => row(it))}</div>
                </div>
              );
            })}
            <div className="px-3"><GetTheApp variant="sheet" /></div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

export interface Account { name: string; email: string; photo: string; onSignOut: () => void; admin?: ReactNode }

/** The account menu: the admin's items first (only for an admin), then the person's own. Used by the nav and the phone's header. */
export function AccountMenuContent({ account, onGo, side = "top", align }: { account: Account; onGo: (s: HostScreen) => void; side?: "top" | "right" | "bottom"; align?: "start" | "end" }) {
  return (
    <DropdownMenuContent side={side} align={align ?? (side === "top" ? "start" : "end")} className="w-[232px]">
      {account.admin}
      <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">{account.email}</DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => onGo("editProfile")} className="gap-2" data-testid="account-profile"><UserRound className="h-4 w-4" /> Profile</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onGo("integrations")} className="gap-2" data-testid="account-integrations"><Link2 className="h-4 w-4" /> Integrations</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onGo("billing")} className="gap-2" data-testid="account-billing"><CreditCard className="h-4 w-4" /> Plan &amp; billing</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onGo("trash")} className="gap-2" data-testid="account-trash"><Trash2 className="h-4 w-4" /> Recently deleted</DropdownMenuItem>
      <GuideMenuItem />
      <NotificationsMenuItem />
      <DropdownMenuSeparator />
      <Appearance />
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={account.onSignOut} className="gap-2" data-testid="account-signout"><LogOut className="h-4 w-4" /> Sign out</DropdownMenuItem>
    </DropdownMenuContent>
  );
}

/** Their picture, or the first letter of their name. */
/** The person's picture (or initial). `light` for a light background (the computer's top bar); dark is the phone's navy header. */
export function AccountAvatar({ account, size = "h-9 w-9", light = false }: { account: Account; size?: string; light?: boolean }) {
  return account.photo ? (
    <img src={account.photo} alt="" className={`${size} shrink-0 rounded-full object-cover ring-1 ${light ? "ring-border" : "ring-white/20"}`} />
  ) : (
    <span className={`flex ${size} shrink-0 items-center justify-center rounded-full text-xs font-bold ${light ? "bg-[#053877] text-white" : "bg-white/10 text-white"}`}>{account.name.trim().charAt(0).toUpperCase()}</span>
  );
}

/** Light, dark, or whatever this device is set to: in the account menu, out of the column's way. */
function Appearance() {
  const { mode, setMode } = useTheme();
  const opts: { m: ThemeMode; icon: typeof Sun; label: string }[] = [
    { m: "light", icon: Sun, label: "Light" },
    { m: "dark", icon: Moon, label: "Dark" },
    { m: "auto", icon: Monitor, label: "Match this device" },
  ];
  return (
    <>
      <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Appearance</DropdownMenuLabel>
      {opts.map(({ m, icon: Icon, label }) => (
        <DropdownMenuItem key={m} onSelect={(e) => { e.preventDefault(); setMode(m); }} className="gap-2" data-testid={`theme-${m}`}>
          <Icon className="h-4 w-4" /> {label}
          {mode === m && <Check className="ml-auto h-4 w-4" />}
        </DropdownMenuItem>
      ))}
    </>
  );
}

/** One icon on the folded menu, its name on hover. */
function RailButton({ tip, onClick, href, active, testid, children }: { tip: string; onClick?: () => void; href?: string; active?: boolean; testid: string; children: ReactNode }) {
  const cls = `flex h-10 w-12 items-center justify-center rounded-full transition-colors ${active ? "bg-[#053877]/[0.12] text-[#053877] dark:bg-white/[0.14] dark:text-white" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {href ? <Link href={href} aria-label={tip} className={cls} data-testid={testid}>{children}</Link> : <button type="button" onClick={onClick} aria-label={tip} aria-current={active ? "page" : undefined} className={cls} data-testid={testid}>{children}</button>}
      </TooltipTrigger>
      <TooltipContent side="right" className="max-w-[16rem] text-balance text-xs">{tip}</TooltipContent>
    </Tooltip>
  );
}

