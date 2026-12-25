import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { NavBar } from "@/components/NavBar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus, ArrowRight } from "lucide-react";

/** The cards' one action style: a bold navy text link with an arrow (UI/UX, 22 Dec: "one style per grid, and no pills"). */
const LINK = "inline-flex items-center gap-1 text-[#053877] underline-offset-4 hover:underline dark:text-[#8fb5e8]";
import type { PublicEvent } from "@shared/schema";
import { detectLocalTimeZone, formatDateInZone, formatTimeInZone } from "@/lib/schedule";
import { SiteFooter } from "@/components/SiteFooter";
import { eventDay, eventTimes } from "@shared/eventTime";
import { InterestDialog } from "@/components/InterestDialog";
import { IconTile } from "@/components/ui/icon-tile";
import { useRadioSwitch } from "@/lib/radioSwitch";
import { onPublicCalendar, showEventCta } from "@shared/episodeEvent";

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;

/**
 * Every member and show event on MilitaryVoices, and the way to put yours here.
 * "Add your event" opens the same short form as "Plan an event with us" on the
 * About page.
 */
/** One card's worth: an event, or MilitaryVoices Radio's week (its days are one thing to the public). */
type Item = { key: string; title: string; tagline: string; image: string; start: Date; end: Date; when: string; href: string; cta: string; agenda?: string;
  /** The date alone, for a past event's small card. */
  short?: string;
  /** A member's own event (24 Nov): its tag, where, and how to get in, in its own zone. */
  tag?: string; where?: string; entry?: string; zone?: string;
  /** An episode or show on the calendar (Add to Events, 22 Dec): its picture sits whole in a wide frame, and the button goes straight out. */
  square?: boolean; ctaHref?: string; card?: string;
  /** Still asking for that picture: the frame stays plain rather than flash an old one. */
  waiting?: boolean };

/** A logo on one flat colour: that colour, so the card's sides carry straight on from it. "" for a photo. */
function flatEdge(img: HTMLImageElement): string {
  try {
    const n = 32, canvas = document.createElement("canvas");
    canvas.width = canvas.height = n;
    const g = canvas.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, n, n);
    const d = g.getImageData(0, 0, n, n).data;
    // Its left and right edges, which are what meet the sides.
    const edge = Array.from({ length: n }, (_, y) => [y * n * 4, (y * n + n - 1) * 4]).flat().map((i) => [d[i], d[i + 1], d[i + 2], d[i + 3]]);
    const mean = [0, 1, 2].map((k) => edge.reduce((sum, p) => sum + p[k], 0) / edge.length);
    return edge.every((p) => p[3] > 250 && mean.every((v, k) => Math.abs(p[k] - v) < 24)) ? `rgb(${mean.map(Math.round).join(",")})` : "";
  } catch { return ""; }
}

/**
 * An episode's or show's picture in a wide card (Andrew, 25 Dec 2026): all of it, nothing cut off. A logo's own flat
 * colour carries on to the sides; a photo gets a soft blurred copy of itself there. The pictures podcasters have today
 * are square; a wide one simply fills the frame.
 */
function WideArt({ src, lazy }: { src: string; lazy?: boolean }) {
  const [flat, setFlat] = useState("");
  // Read its edges from a copy, so a picture server that won't allow that still shows the picture.
  const look = () => {
    const probe = new Image();
    probe.crossOrigin = "anonymous";
    probe.onload = () => setFlat(flatEdge(probe));
    probe.src = src;
  };
  return (
    <span className="relative block h-full w-full overflow-hidden" style={flat ? { background: flat } : undefined} data-testid="wide-art">
      {!flat && <img src={src} alt="" aria-hidden="true" loading={lazy ? "lazy" : undefined} className="absolute inset-0 h-full w-full scale-125 object-cover blur-2xl brightness-75" />}
      <img src={src} alt="" loading={lazy ? "lazy" : undefined} onLoad={look} className="relative h-full w-full object-contain" />
    </span>
  );
}

/**
 * A show's event wears its Guest Card (Andrew, 25 Dec 2026: "we need to use the cards for Events"): 16:9, edge to edge.
 * Where there's no card to show, the picture the event has, whole in the same frame.
 */
function ShowArt({ card, src, waiting, lazy }: { card?: string; src: string; waiting?: boolean; lazy?: boolean }) {
  const [none, setNone] = useState(false);
  if (card && !none) return <img src={card} alt="" loading={lazy ? "lazy" : undefined} onError={() => setNone(true)} className="h-full w-full object-cover" data-testid="event-card" />;
  return waiting || !src ? null : <WideArt key={src} src={src} lazy={lazy} />;
}

/** Where Listen or See the show goes, when it's a page of ours: their handle, and the episode's key if it names one. */
function ourShowPage(url: string | null | undefined): { handle: string; key: string } | null {
  try {
    const u = new URL(url ?? "");
    if (!/(^|\.)militaryvoices\.(io|ai)$/.test(u.hostname)) return null;
    const m = /^\/([\w-]+)(?:\/show\/[^/]*-(h\d+))?\/?$/.exec(u.pathname);
    return m ? { handle: m[1], key: m[2] ?? "" } : null;
  } catch { return null; }
}
/** A picture that came from their podcast (not one they chose for the event itself). */
const fromPodcast = (image: string) => !image || /\/podcast-art\/|\/api\/public\/episode-art\//.test(image);
/** A picture made for one episode, not the show's cover. */
const episodesOwn = (image: string) => /\/episode-[\w-]+\.\w+$|\/api\/public\/episode-art\//.test(image);
type ShowPictures = { show: { title: string; artworkUrl: string } | null; episodes: { key: string; artworkUrl: string }[] };

/** The next week MilitaryVoices Radio is on air (Andrew, 21 Nov 2026): Mon 7 – Fri 11 Dec, 7 am – 10 pm ET. Shown until its days are in the schedule. */
/** Radio launch week, Mon 16 – Fri 20 Nov 2026 (never "the Marathon"). */
const RADIO_LAUNCH_WEEK = "2026-11-16";
const NEXT_RADIO = { week: "2026-12-07", firstUtc: "2026-12-07T12:00:00.000Z", lastUtc: "2026-12-11T12:00:00.000Z" } as const;

export default function Events() {
  const { data: events, isLoading } = useQuery<PublicEvent[]>({ queryKey: ["/api/events"] });
  const { data: dx } = useQuery<{ days: { startAtUtc: string }[] }>({ queryKey: ["/api/dx"] });
  const radioOn = useRadioSwitch() === "on";
  const zone = detectLocalTimeZone();
  // Only member, lineup and show events; the legacy MV-run featured events stay off the public list (PM, 22 Dec).
  const listed = (events ?? []).filter(onPublicCalendar);
  // A show event keeps a copy of the picture from the day it was added. Ask their show page for the one that episode (or
  // show) has now, so the calendar and their website show the same one. Read only; nothing about the event changes.
  const handles = Array.from(new Set(listed.filter((e) => showEventCta(e.occasion)).map((e) => ourShowPage(e.joinUrl)?.handle).filter((h): h is string => !!h)));
  const shows = useQueries({ queries: handles.map((h) => ({ queryKey: [`/api/public/site/${h}`], retry: false, staleTime: 60_000 })) });
  const pictureOf = (e: PublicEvent): { image: string; waiting?: boolean } => {
    const page = ourShowPage(e.joinUrl);
    if (!page || !fromPodcast(e.imageUrl)) return { image: e.imageUrl };
    const q = shows[handles.indexOf(page.handle)];
    if (q?.isLoading) return { image: e.imageUrl, waiting: true };
    const site = q?.data as ShowPictures | null | undefined;
    const now = page.key ? site?.episodes?.find((x) => x.key === page.key)?.artworkUrl : site?.show?.title === e.tagline ? site?.show?.artworkUrl : "";
    // Their site has only the show's cover for it now: the guest's picture this event already has is the better one.
    if (page.key && now === site?.show?.artworkUrl && episodesOwn(e.imageUrl)) return { image: e.imageUrl };
    return { image: now || e.imageUrl };
  };
  const items: Item[] = listed.map((e) => {
    const start = new Date(e.startAtUtc);
    const slug = e.isFeatured ? "" : e.slug;
    if (e.kind) {
      const tz = e.timezone || "America/New_York";
      const endIso = e.endAtUtc || new Date(start.getTime() + e.durationHours * 3600_000).toISOString();
      const city = (e.venueAddress.split(",").slice(-2).join(",").trim() || e.venueName);
      // An episode or show (Add to Events): Listen, Watch or See the show, straight to it; no sign-up line, no tag.
      const cta = showEventCta(e.occasion);
      if (cta) {
        return {
          key: e.slug, title: e.name, tagline: e.description.split("\n")[0].slice(0, 180), ...pictureOf(e), start, end: new Date(endIso),
          // The time stays on one line on a phone ("4:00–5:00 PM ET", never a lone "ET").
          when: `${eventDay(e.startAtUtc, tz)} · ${eventTimes(e.startAtUtc, endIso, tz).replace(/ /g, "\u00a0").replace(/–/g, "\u2060–\u2060")}`, short: eventDay(e.startAtUtc, tz), zone: tz,
          href: `/event/${e.slug}`, ctaHref: e.joinUrl || undefined, cta, where: e.tagline ? `${e.tagline} · Online` : "Online", square: true, card: `/api/public/event-card/${e.id}.jpg`,
        };
      }
      return {
        key: e.slug, title: e.name, tagline: e.tagline || e.description.split("\n")[0].slice(0, 180), image: e.imageUrl, start, end: new Date(endIso),
        when: `${eventDay(e.startAtUtc, tz)} · ${eventTimes(e.startAtUtc, endIso, tz)}`, short: eventDay(e.startAtUtc, tz), zone: tz,
        href: `/event/${e.slug}`, cta: e.signupMode === "free" ? "Register" : "See the event",
        tag: e.kind === "me" ? "" : "Lineup", where: e.mode === "person" ? `In person${city ? ` · ${city}` : ""}` : "Online",
        entry: e.signupMode === "free" ? "Free · Register to attend" : "Free · No sign-up needed",
      };
    }
    return {
      key: e.slug, title: e.name, tagline: e.tagline, image: e.imageUrl, start, end: new Date(start.getTime() + e.durationHours * 3600_000),
      when: `${formatDateInZone(start, zone)} · ${formatTimeInZone(start, zone)} · ${e.durationHours} hours, live`, short: formatDateInZone(start, zone),
      href: slug ? `/event/${slug}` : "/marathon", cta: "See the event", agenda: slug ? `/event/${slug}/agenda` : "/agenda",
    };
  });
  // Radio: one card per week on air. Only weekdays count (a weekend rehearsal day, like Sun 15 Nov, made the
  // card read "Mon, Nov 16 – Sun, Nov 15"), in order, grouped by the Monday of their week in Eastern time.
  const ET = "America/New_York";
  const weeks = new Map<string, Date[]>();
  for (const d of (dx?.days ?? []).map((x) => new Date(x.startAtUtc)).sort((x, y) => x.getTime() - y.getTime())) {
    const wd = new Intl.DateTimeFormat("en-US", { timeZone: ET, weekday: "short" }).format(d);
    if (wd === "Sat" || wd === "Sun") continue;
    const monday = new Date(d.getTime() - (["Mon", "Tue", "Wed", "Thu", "Fri"].indexOf(wd)) * 86_400_000);
    const key = new Intl.DateTimeFormat("en-CA", { timeZone: ET }).format(monday);
    weeks.set(key, [...(weeks.get(key) ?? []), d]);
  }
  // The next week on air (Andrew, 21 Nov: the week of Mon 7 Dec), shown before its days are in the schedule.
  if (!weeks.has(NEXT_RADIO.week)) weeks.set(NEXT_RADIO.week, [new Date(NEXT_RADIO.firstUtc), new Date(NEXT_RADIO.lastUtc)]);
  // No Radio cards, coming or past, while the station is on a break (Andrew, 14 Dec).
  for (const [week, days] of radioOn ? Array.from(weeks.entries()) : []) {
    const first = days[0], last = days[days.length - 1];
    // Each date stays on one line ("Fri, Nov 20", never "Nov / 20").
    const day = (d: Date) => formatDateInZone(d, ET).replace(/ /g, "\u00a0");
    const range = `${day(first)} – ${day(last)}`;
    const ahead = last.getTime() + 15 * 3600_000 >= Date.now();
    items.push({
      key: `radio-${week}`, title: week === RADIO_LAUNCH_WEEK ? "MilitaryVoices Radio launch week" : "MilitaryVoices Radio",
      tagline: "The live station for military and veteran voices: shows live from wherever their hosts are, weekdays 7\u00a0am to 10\u00a0pm Eastern.",
      // The launch art has "Nov 16 – 20 · free beta" on it, so it stays with that week.
      image: week === RADIO_LAUNCH_WEEK ? "/dx/hero.jpg?v=io" : "/dx/onair.jpg", start: first, end: new Date(last.getTime() + 15 * 3600_000),
      when: ahead && week === NEXT_RADIO.week ? `Starting Monday, December 7 · weekdays, 7\u00a0am – 10\u00a0pm ET` : `${range} · weekdays, 7\u00a0am – 10\u00a0pm ET`,
      short: range, href: "/radio", cta: "Tune in",
    });
  }
  const now = Date.now();
  const upcoming = items.filter((i) => i.end.getTime() >= now).sort((a, b) => a.start.getTime() - b.start.getTime());
  const past = items.filter((i) => i.end.getTime() < now).sort((a, b) => b.start.getTime() - a.start.getTime());
  const addButton = (
    <Button size="lg" className="gap-2 rounded-full bg-[#F0A71F] px-6 font-medium text-[#1a1200] hover:bg-[#f5b94a]" data-testid="button-add-event">
      <Plus className="h-4 w-4" /> Add your event
    </Button>
  );

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <NavBar />
      <header className="bg-[#000741] text-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-12 sm:px-6 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#F0A71F]">Events</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl" style={HEADLINE_FONT} data-testid="text-events-title">
              Military and veteran voices
            </h1>
            <p className="mt-3 max-w-xl text-white/70">Watch one, take part in one, or put on your own.</p>
          </div>
          <InterestDialog intent="register" trigger={addButton} />
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">
        {/* What's coming, then what's over, in the same compact cards (Andrew, 22 Dec: "Make them the same size as the
            previous"). No Upcoming/Past tabs (25 Nov). */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
          {isLoading ? (
            <Skeleton className="aspect-[3/4] w-full rounded-2xl" />
          ) : upcoming.length === 0 ? (
            <p className="col-span-full rounded-2xl border border-dashed border-border p-8 text-center text-muted-foreground">Nothing scheduled yet. Check back soon.</p>
          ) : (
            upcoming.map((item) => (
              <article key={item.key} className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition-shadow hover:shadow-md" data-testid={`event-${item.key}`}>
                <Link href={item.href} className={`block overflow-hidden bg-[#000741] ${item.square ? "aspect-video" : "h-40 sm:h-auto sm:aspect-video"}`}>
                  {item.square ? <ShowArt card={item.card} src={item.image} waiting={item.waiting} /> : item.image ? (
                    <img src={item.image} alt="" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
                  ) : item.zone ? (
                    // No artwork: the date, in the event's own zone.
                    <span className="flex h-full w-full flex-col items-center justify-center text-white" style={{ background: "radial-gradient(ellipse 70% 120% at 82% 50%, #0d3a8a 0%, #05175a 40%, #000741 75%)" }}>
                      <span className="text-xs font-bold uppercase tracking-[0.2em] text-[#F0A71F]">{item.start.toLocaleDateString("en-US", { timeZone: item.zone, month: "short" })}</span>
                      <span className="text-4xl font-bold leading-none" style={HEADLINE_FONT}>{item.start.toLocaleDateString("en-US", { timeZone: item.zone, day: "numeric" })}</span>
                    </span>
                  ) : null}
                </Link>
                <div className="flex flex-1 flex-col p-3 sm:p-4">
                  {/* The day on one line, the time on the next, so a narrow card never splits "December 22". No icon, like the past cards (UI/UX). */}
                  <span className="flex flex-col text-xs text-muted-foreground">{item.when.split(" · ").map((part, i) => <span key={i}>{part.replace(/ (\d)/g, "\u00a0$1")}</span>)}</span>
                  <Link href={item.href} className="mt-1 text-balance font-semibold leading-snug text-card-foreground hover:underline">{item.title}</Link>
                  {item.where && <span className="mt-1 text-xs text-muted-foreground">{item.where}</span>}
                  {item.tag && <span className="mt-1 text-xs font-semibold text-[#8a5a00] dark:text-[#F0A71F]">{item.tag}</span>}
                  {item.entry && <span className="mt-1 text-xs font-semibold text-[#053877] dark:text-[#8ab4f8]">{item.entry}</span>}
                  {/* The same bold navy link as the past cards' Listen →: one style per grid, no pills (UI/UX). */}
                  <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-3 text-sm font-semibold">
                    {item.ctaHref ? (
                      <a href={item.ctaHref} target="_blank" rel="noreferrer" className={LINK} data-testid={`event-cta-${item.key}`}>{item.cta} <ArrowRight className="h-3.5 w-3.5" /></a>
                    ) : (
                      <Link href={item.href} className={LINK}>{item.cta} <ArrowRight className="h-3.5 w-3.5" /></Link>
                    )}
                    {item.agenda && <Link href={item.agenda} className={LINK}>Agenda</Link>}
                  </div>
                </div>
              </article>
            ))
          )}

          {/* Always last: the way in for the next one. */}
          <InterestDialog
            intent="register"
            trigger={
              <button type="button" className="flex min-h-48 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#053877]/30 bg-[#053877]/[0.03] p-4 text-center sm:p-6 transition-colors hover:border-[#053877]/60 hover:bg-[#053877]/[0.06] dark:border-white/20 dark:bg-white/[0.03]" data-testid="card-add-event">
                <IconTile icon={Plus} art="calendar" />
                <span className="mt-3 text-lg font-bold tracking-tight text-foreground" style={HEADLINE_FONT}>Add your event</span>
                <span className="mt-1.5 max-w-xs text-xs text-muted-foreground [text-wrap:pretty] sm:text-sm">
                  Running a day for your community? Put it on MilitaryVoices, with the studio, the green room and a page like this one.
                </span>
              </button>
            }
          />
        </div>

        {past.length > 0 && (
          <section className="mt-12" data-testid="events-past">
            <h2 className="text-lg font-bold tracking-tight text-foreground" style={HEADLINE_FONT}>Past events</h2>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
              {past.map((item) => (
                <Link key={item.key} href={item.href} className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition-shadow hover:shadow-md" data-testid={`past-${item.key}`}>
                  <span className={`block overflow-hidden bg-[#000741] ${item.square ? "aspect-video" : "h-40 sm:h-auto sm:aspect-video"}`}>
                    {item.square ? <ShowArt card={item.card} src={item.image} waiting={item.waiting} lazy /> : !item.image ? null : <img src={item.image} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />}
                  </span>
                  <span className="flex flex-1 flex-col p-3 sm:p-4">
                    <span className="text-xs text-muted-foreground">{item.short ?? item.when}</span>
                    <span className="mt-1 text-balance font-semibold leading-snug text-card-foreground">{item.title}</span>
                    <span className="mt-auto inline-flex items-center gap-1 pt-3 text-sm font-semibold text-[#053877] group-hover:underline dark:text-[#8fb5e8]">{item.square ? item.cta : "See how it went"} <ArrowRight className="h-3.5 w-3.5" /></span>
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
