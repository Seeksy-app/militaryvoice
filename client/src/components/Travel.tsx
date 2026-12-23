import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, BedDouble, Briefcase, ChevronDown, ChevronsUp, SlidersHorizontal, Clock, ExternalLink, Info, Loader2, Luggage, MapPin, Phone, PhoneCall, Plane, PlaneLanding, PlaneTakeoff, Search, ShieldCheck, Tag as TagIcon, Users, X } from "lucide-react";
import { airlineByIata, perkFor, type TravelerStatus } from "@shared/militaryFares";
import { AIRPORTS, airlineColor, airlineName, airlineSite, airportName, checkedOn, deskOf, membershipLabel, perkTags, truePrice, type Perk } from "@/lib/travelPerks";
import { TravelSky } from "@/components/TravelSky";
import { Banner, BrandLogo, DateField, Field, GOLD, HEAD, Select, Tag, call, list, money, todayEt } from "@/components/TravelParts";
import { airlineLogo, airlineMark } from "@/lib/brandLogos";
import { PlaceInput, placeCodes, placeText } from "@/components/TravelPlaces";
import { HotelFields, HotelsBody, useHotels } from "@/components/TravelHotels";

// Travel (Andrew, 26 Nov 2026): a trip and the creator's status, flights from the server's Parallel search
// (server/creatorTravel.ts) with each airline's perk for them, and "Have us call" for airlines whose military fare is
// phone-only. Calls go out only while the server's gate is on (callsLive); until then a request is saved and the page
// says so. We never book or pay. The look follows Andrew's target (exports/travel-andrew-target.webp, 26 Nov); the
// words and numbers are ours, from shared/militaryFares.ts.

const SHOWN = 8;
const CALLS_AT_ONCE = 3; // the server's calls a day

// What the server sends (server/creatorTravel.ts).
type Leg = { departure_airport: string; departure_time: string; arrival_airport: string; arrival_time: string; duration_minutes: number; stops: number; layovers: { airport: string }[] };
type Result = { i: number; price: number | null; url: string; iata: string; airline: string; flights: string[]; outbound: Leg; inbound: Leg | null; perk: Perk | null; canCall: boolean };
type Query = { from: string; to: string; depart: string; return: string; status: TravelerStatus };
type SearchResponse = { searchId: number; cached: boolean; searchesLeft: number | null; query: Query; results: Result[]; perks?: Perk[]; callsLive: boolean };
type Report = { available: "yes" | "no" | "unknown"; militaryFare: number | null; difference: number | null; conditions: string; summary: string };
export type CallView = { id: number; iata: string; airline: string; traveler: TravelerStatus; flight: { from: string; to: string; depart: string; return: string; flights: string[] }; webPrice: number | null; status: "waiting" | "calling" | "done" | "failed"; report: Report | null; error: string; createdAt: string; updatedAt: string;
  /** The flights this call asks about, ranked across all their picks (Engineering 6ff4b39d); older calls hold one. */
  flights?: { rank: number; flight: CallView["flight"]; webPrice: number | null; report: (Report & { rank: number }) | null }[] };

export const ymdNice = (d: string) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : "");
const clock = (t: string) => { const m = /(\d{2}):(\d{2})$/.exec(t); if (!m) return t; const h = Number(m[1]); return `${h % 12 || 12}:${m[2]} ${h < 12 ? "am" : "pm"}`; };
const dur = (m: number | null | undefined) => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m` : "");
const tripKey = (t: { from: string; to: string; depart: string; return: string }) => `${t.from}|${t.to}|${t.depart}|${t.return || ""}`;
const sameFlights = (a: string[], b: string[]) => a.join() === b.join();
const whoFor = (s: TravelerStatus) => (s === "veteran" ? "veterans and retirees" : "active duty, Guard and Reserve");

/** "Tampa (TPA)", "tpa" or "Tampa" → TPA. */
function codeOf(v: string): string {
  const s = v.trim();
  const paren = /\(([A-Za-z]{3})\)\s*$/.exec(s);
  if (paren) return paren[1].toUpperCase();
  if (/^[A-Za-z]{3}$/.test(s)) return s.toUpperCase();
  const lower = s.toLowerCase();
  const hit = AIRPORTS.find(([, n]) => n.toLowerCase() === lower) ?? (lower.length >= 3 ? AIRPORTS.find(([, n]) => n.toLowerCase().startsWith(lower)) : undefined);
  return hit ? hit[0] : "";
}
const label = (code: string) => (code ? `${airportName(code)} (${code})` : "");
/** "BWI,DCA,IAD" → Washington; one code → its city. For the example's header. */
// A search over a city's airports reads as the area (PM, 29 Nov: the example is BWI,DCA,IAD → "Washington, DC area").
const METROS: [string[], string][] = [[["DCA", "IAD", "BWI"], "Washington, DC area"], [["JFK", "LGA", "EWR"], "New York area"], [["ORD", "MDW"], "Chicago area"], [["SFO", "OAK", "SJC"], "San Francisco Bay Area"], [["LAX", "BUR", "LGB", "SNA", "ONT"], "Los Angeles area"]];
function placeName(codes: string): string {
  const cs = codes.split(",").map((c) => c.trim()).filter(Boolean);
  if (cs.length > 1) return METROS.find(([m]) => cs.every((c) => m.includes(c)))?.[1] ?? airportName(cs[0]);
  return airportName(cs[0] ?? "");
}
/** "Dec 13–19", or "Dec 30 – Jan 5" across a month. */
function dayRange(a: string, b: string): string {
  const f = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
  if (!b) return f(a, { month: "short", day: "numeric" });
  return a.slice(0, 7) === b.slice(0, 7) ? `${f(a, { month: "short", day: "numeric" })}–${f(b, { day: "numeric" })}` : `${f(a, { month: "short", day: "numeric" })} – ${f(b, { month: "short", day: "numeric" })}`;
}
/** "checked today 6:02 am", "checked yesterday 6:02 am" or "checked Nov 27", from checkedAt in Eastern time. */
function checkedLabel(iso: string): string {
  const t = new Date(iso);
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const time = t.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).replace(" AM", " am").replace(" PM", " pm");
  const today = day(new Date());
  const yesterday = day(new Date(Date.now() - 864e5));
  return day(t) === today ? `checked today ${time}` : day(t) === yesterday ? `checked yesterday ${time}` : `checked ${t.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" })}`;
}
type Example = { from: string; to: string; depart: string; return: string; checkedAt: string | null; results: Result[] };

/** What active duty gets on this airline, for a veteran's info tag ("Active duty: 3 free bags"); "" for nothing. */
function activeOnly(iata: string): string {
  const a = airlineByIata(iata);
  const t = a ? perkTags(perkFor(a, "active") as Perk, "active") : null;
  if (!t) return "";
  if (t.freeBags) return `Active duty: ${t.freeBags} free ${t.freeBags === 1 ? "bag" : "bags"}`;
  if (t.bags) return `Active duty: ${t.bags.charAt(0).toLowerCase()}${t.bags.slice(1)}`;
  if (t.fare) return `Active duty: ${t.fare}`;
  return t.phone ? "Active duty: military fare by phone" : "";
}

/** The phone fare that beats the web price on a finished call, else null. */
function phoneWin(c: CallView | undefined): number | null {
  if (!c || c.status !== "done" || c.report?.available !== "yes") return null;
  const fare = c.report.militaryFare;
  return fare != null && c.webPrice != null && fare < c.webPrice ? fare : null;
}

export function Travel({ serviceStatus }: { serviceStatus?: string | null }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<TravelerStatus>(() => (/active|guard|reserve/i.test(serviceStatus ?? "") ? "active" : "veteran"));
  const [fromText, setFromText] = useState("");
  const [toText, setToText] = useState("");
  // What was picked from the suggestions, kept while the box still shows it: a metro searches all its airports.
  const [fromPick, setFromPick] = useState<{ text: string; code: string } | null>(null);
  const [toPick, setToPick] = useState<{ text: string; code: string } | null>(null);
  const [leave, setLeave] = useState("");
  const [back, setBack] = useState("");
  // Round trip | One way (Andrew, 29 Nov): one way hides Return; it replaces the optional Return with its X.
  const [way, setWay] = useState<"round" | "one">("round");
  // Filters on the flights already loaded (Andrew, 29 Nov: "search by airline, search by round trip or stops").
  const [stops, setStops] = useState<"any" | "0" | "1">("any");
  const [airlines, setAirlines] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [sort, setSort] = useState<"deal" | "price">("deal");
  const [bags, setBags] = useState(1);
  const [openRow, setOpenRow] = useState<number | null>(null);
  // Flights | Hotels (Andrew, 26 Nov: "Add hotels"); ?tab=hotels opens on Hotels.
  const [tab, setTab] = useState<"flights" | "hotels">(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("tab") === "hotels" ? "hotels" : "flights"));
  const pickTab = (t: "flights" | "hotels") => {
    setTab(t);
    try { const u = new URL(window.location.href); if (t === "hotels") u.searchParams.set("tab", "hotels"); else u.searchParams.delete("tab"); window.history.replaceState(window.history.state, "", u); } catch { /* the tab still switches */ }
  };
  const hotels = useHotels(status, tab === "hotels");
  // Every airline's perk for this status, for the page before a search.
  const allPerks = useQuery<{ perks: Perk[] }>({ queryKey: [`/api/travel/perks?status=${status}`], queryFn: () => call("GET", `/api/travel/perks?status=${status}`), staleTime: 60 * 60_000, enabled: tab === "flights" });
  // Andrew's target lays the search and each flight out on one line. That needs about 1000px, which the page has with
  // the nav tucked or on a big screen; narrower, the same pieces sit on two lines. Measured, since the nav changes it.
  const [box, setBox] = useState<HTMLElement | null>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (!box) return;
    setWide(box.getBoundingClientRect().width >= 1000);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width >= 1000));
    ro.observe(box);
    return () => ro.disconnect();
  }, [box]);

  // A real search, run once a day by the server (GET /api/travel/example), for the page before their own search (Andrew,
  // 29 Nov: "Yes, real example"). Their own results replace it.
  const example = useQuery<Example>({ queryKey: [`/api/travel/example?status=${status}`], queryFn: () => call("GET", `/api/travel/example?status=${status}`), staleTime: 30 * 60_000, enabled: tab === "flights" });
  const [exOpen, setExOpen] = useState<number | null>(null);
  const exRows = useMemo(() => [...(example.data?.results ?? [])].filter((r) => r.price != null).sort((a, b) => a.price! - b.price!).slice(0, 5), [example.data]);

  const search = useMutation({
    mutationFn: (q: Query) => call<SearchResponse>("POST", "/api/travel/search", q),
    onSuccess: () => { setAll(false); setOpenRow(null); setStops("any"); setAirlines([]); setPicking(false); setPicks([]); setConfirming(false); },
  });
  const calls = useQuery<{ calls: CallView[]; callsLive: boolean }>({
    queryKey: ["/api/travel/calls"],
    queryFn: () => call("GET", "/api/travel/calls"),
    refetchInterval: (q) => {
      const cs = q.state.data?.calls ?? [];
      return cs.some((c) => c.status === "calling") ? 15_000 : cs.some((c) => c.status === "waiting") && q.state.data?.callsLive ? 60_000 : false;
    },
  });
  // "Have us call" (Andrew, 29 Nov): they pick up to 3 flights, same airline or several, and we call each airline once
  // about its picks. Picking, then a confirm, then one request with the picks in their order.
  const [picking, setPicking] = useState(false);
  const [picks, setPicks] = useState<number[]>([]);
  const [confirming, setConfirming] = useState(false);
  const stopPicking = () => { setPicking(false); setPicks([]); setConfirming(false); };
  const askCalls = useMutation({
    mutationFn: (flights: { searchId: number; i: number }[]) => call("POST", "/api/travel/calls", { flights }),
    onSuccess: () => stopPicking(),
    onSettled: () => qc.invalidateQueries({ queryKey: ["/api/travel/calls"] }),
  });

  const from = fromPick?.text === fromText ? fromPick.code : codeOf(fromText);
  const to = toPick?.text === toText ? toPick.code : codeOf(toText);
  const formError = !from && fromText.trim().length >= 3 ? "Pick From from the list, or type its 3-letter code." : !to && toText.trim().length >= 3 ? "Pick To from the list, or type its 3-letter code." : from && from === to ? "From and To are the same airport." : "";
  const ready = !!from && !!to && !!leave && from !== to && (way === "one" || !!back);
  const go = () => { if (ready) search.mutate({ from, to, depart: leave, return: way === "one" ? "" : back, status }); };
  // The server ties perks and calls to the status searched, so a switch searches again (from its 30-minute store).
  const pickStatus = (s: TravelerStatus) => { setStatus(s); const q = search.data?.query; if (q && q.status !== s && !search.isPending) search.mutate({ ...q, status: s }); };

  const data = search.data;
  const trip = data?.query;
  const loaded = useMemo(() => [...(data?.results ?? [])].sort((a, b) => (a.price ?? 1e9) - (b.price ?? 1e9)), [data]);
  // The airlines in these results, with how many flights each, for the Airlines filter.
  const carriers = useMemo(() => {
    const by = new Map<string, { iata: string; name: string; n: number }>();
    for (const r of loaded) { const x = by.get(r.iata) ?? { iata: r.iata, name: airlineName(r.iata, r.airline), n: 0 }; x.n++; by.set(r.iata, x); }
    return Array.from(by.values()).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  }, [loaded]);
  const maxStops = (r: Result) => Math.max(r.outbound.stops ?? 0, r.inbound?.stops ?? 0);
  const filtered = stops !== "any" || airlines.length > 0;
  const results = useMemo(() => loaded.filter((r) => (stops === "any" || maxStops(r) <= Number(stops)) && (!airlines.length || airlines.includes(r.iata))), [loaded, stops, airlines]);
  const clearFilters = () => { setStops("any"); setAirlines([]); };
  const allCalls = calls.data?.calls ?? [];
  const callsLive = data?.callsLive ?? calls.data?.callsLive ?? false;
  // This trip's calls: the newest per airline (the server lists newest first).
  const tripCalls = useMemo(() => {
    if (!trip) return [] as CallView[];
    const k = tripKey(trip);
    const by = new Map<string, CallView>();
    for (const c of allCalls) if (tripKey(c.flight) === k && c.traveler === trip.status && !by.has(c.iata)) by.set(c.iata, c);
    return Array.from(by.values());
  }, [allCalls, trip]);
  const toCall = useMemo(() => {
    const seen = new Set<string>();
    return loaded.filter((r) => r.canCall && !seen.has(r.iata) && seen.add(r.iata)).slice(0, CALLS_AT_ONCE);
  }, [loaded]);
  const pending = tripCalls.filter((c) => c.status === "waiting" || c.status === "calling");
  const finished = byFlight(tripCalls.filter((c) => c.status === "done" || c.status === "failed"));
  // A phone fare that beats the web price moves its flight to its new place in the list.
  const rows = useMemo(() => {
    const byIata = new Map(tripCalls.map((c) => [c.iata, c]));
    return results
      .map((r) => {
        const c = byIata.get(r.iata);
        // A call about several flights answers each one; the row reads its own flight's answer.
        const f = c?.flights?.find((x) => sameFlights(x.flight.flights, r.flights));
        const mine = c && f ? { ...c, webPrice: f.webPrice ?? c.webPrice, report: f.report } : c && sameFlights(c.flight.flights, r.flights) ? c : undefined;
        return { r, call: mine, phone: phoneWin(mine) };
      })
      .sort((a, b) => (a.phone ?? a.r.price ?? 1e9) - (b.phone ?? b.r.price ?? 1e9));
  }, [results, tripCalls]);

  // Other trips asked about, one line each.
  const otherTrips = useMemo(() => {
    const k = trip ? tripKey(trip) : "";
    const groups = new Map<string, CallView[]>();
    for (const c of allCalls) { const key = tripKey(c.flight); if (key === k) continue; groups.set(key, [...(groups.get(key) ?? []), c]); }
    return Array.from(groups.values()).slice(0, 3);
  }, [allCalls, trip]);

  // "Search this route": the example's trip in the form, ready for Find Flights.
  const fillFromExample = (x: Example) => {
    const fromName = placeName(x.from);
    setFromText(x.from.includes(",") ? fromName : label(x.from)); setFromPick({ text: x.from.includes(",") ? fromName : label(x.from), code: x.from });
    setToText(x.to.includes(",") ? placeName(x.to) : label(x.to)); setToPick({ text: x.to.includes(",") ? placeName(x.to) : label(x.to), code: x.to });
    setLeave(x.depart); setBack(x.return); setWay(x.return ? "round" : "one");
    try { box?.scrollIntoView({ behavior: "smooth", block: "start" }); } catch { /* the form is filled either way */ }
  };

  const showTrip = (f: CallView["flight"], s: TravelerStatus) => {
    setFromText(label(f.from)); setToText(label(f.to)); setLeave(f.depart); setBack(f.return); setWay(f.return ? "round" : "one"); setStatus(s);
    search.mutate({ from: f.from, to: f.to, depart: f.depart, return: f.return, status: s });
  };

  // Best deal for you (Andrew, 26 Nov): fare + the bags they'd pay for − the ones they get free. A fee we don't have
  // keeps a flight out of that order; those come after, by fare, under a line that says why.
  const priced = useMemo(() => rows.map((x) => ({ ...x, tp: x.r.price != null ? truePrice(x.phone ?? x.r.price, x.r.perk, bags, trip!.status) : null })), [rows, bags]);
  // Lowest price goes by the big number each row shows: the price with their bags, or the fare when a bag fee isn't listed.
  const shownPrice = (x: (typeof priced)[number]) => x.tp?.total ?? x.phone ?? x.r.price ?? 1e9;
  const known = sort === "deal" ? priced.filter((x) => x.tp?.total != null).sort((a, b) => a.tp!.total! - b.tp!.total!) : [...priced].sort((a, b) => shownPrice(a) - shownPrice(b));
  const unknown = sort === "deal" ? priced.filter((x) => x.tp?.total == null) : [];
  const shownKnown = all ? known : known.slice(0, SHOWN);
  const shownUnknown = all ? unknown : unknown.slice(0, Math.max(0, SHOWN - known.length));
  const canPick = (r: Result) => r.canCall && trip?.status === "active" && !pending.length;
  const togglePick = (i: number) => setPicks((p) => (p.includes(i) ? p.filter((x) => x !== i) : p.length >= CALLS_AT_ONCE ? p : [...p, i]));
  const startPicking = (i?: number) => { setPicking(true); setConfirming(false); if (i != null) setPicks((p) => (p.includes(i) || p.length >= CALLS_AT_ONCE ? p : [...p, i])); };
  // The airlines we'd call, in the order of their first pick.
  const pickAirlines = Array.from(new Set(picks.map((i) => loaded.find((r) => r.i === i)).filter(Boolean).map((r) => airlineName(r!.iata, r!.airline))));
  const row = (x: (typeof priced)[number], best = false) => <FlightRow key={x.r.i} r={x.r} best={best} badge={sort === "deal"} searchedFrom={trip!.from} searchedTo={trip!.to} status={trip!.status} phoneFare={x.phone} call={x.call} tp={x.tp} bags={bags} open={openRow === x.r.i} onOpen={() => setOpenRow(openRow === x.r.i ? null : x.r.i)}
    onAsk={canPick(x.r) && !picking ? () => startPicking(x.r.i) : undefined}
    pick={picking && canPick(x.r) ? { on: picks.includes(x.r.i), full: picks.length >= CALLS_AT_ONCE && !picks.includes(x.r.i), toggle: () => togglePick(x.r.i) } : undefined} />;
  const searched = trip && !search.isPending;

  return (
    <section ref={setBox} data-wide={wide} className="group/travel mx-auto max-w-[1440px] pb-16 pt-1" data-testid="travel">

      {/* Andrew's target v2: the title on a photographic sky, then the trip on a white card that floats over its foot. */}
      <div className="relative">
        <div className="relative overflow-hidden rounded-t-3xl px-3 pb-[64px] pt-6 sm:px-6 sm:pb-[78px] sm:pt-8">
          <TravelSky />
          <div className="relative flex items-center gap-3 sm:gap-5">
            <span className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-[16px] bg-[#0b3a78] text-white shadow-[0_8px_18px_-8px_rgba(5,56,119,0.7)] sm:h-[62px] sm:w-[62px]">
              <Briefcase className="h-8 w-8 sm:h-9 sm:w-9" strokeWidth={2} />
              <Plane className="absolute left-1/2 top-[54%] h-[15px] w-[15px] -translate-x-1/2 -translate-y-1/2 sm:h-4 sm:w-4" fill="currentColor" strokeWidth={1.5} />
            </span>
            <span className="h-12 w-[3px] shrink-0 rounded-full sm:h-[60px]" style={{ background: GOLD }} />
            <div className="min-w-0">
              <h1 className="text-[36px] font-bold leading-none tracking-tight text-[#0b1b33] sm:text-[50px] dark:text-white" style={HEAD}>Travel</h1>
              <p className="mt-1.5 max-w-[530px] text-[15px] leading-snug text-[#33425a] text-balance sm:mt-2 sm:text-[20px] group-data-[wide=true]/travel:max-w-none dark:text-white/80">Compare flights, hotels and military travel benefits in one&nbsp;place.</p>
            </div>
          </div>
        </div>

        <div className="relative z-10 -mt-[52px] rounded-[22px] border border-white bg-card px-3 py-3.5 shadow-[0_18px_40px_-18px_rgba(5,56,119,0.38),0_2px_6px_rgba(11,27,51,0.06)] sm:-mt-[62px] sm:px-5 sm:py-4 dark:border-white/10">
          {/* Top row: who's travelling on the left, Flights | Hotels on the right (one pill pair, the card's only addition). */}
          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="grid grid-cols-2 gap-2 sm:flex sm:gap-3" role="radiogroup" aria-label="I'm">
            {(["veteran", "active"] as const).map((s) => {
              const on = status === s;
              const Icon = s === "veteran" ? Users : ChevronsUp;
              return (
                <button key={s} type="button" role="radio" aria-checked={on} onClick={() => (tab === "hotels" ? setStatus(s) : pickStatus(s))} className={`flex items-center justify-center gap-2.5 rounded-full border px-3 py-2 text-[13.5px] font-bold leading-tight transition-colors sm:min-h-[40px] sm:justify-start sm:px-6 sm:text-[16px] ${on ? "border-[#0b2f63] bg-[#0b2f63] text-white shadow-[0_0_0_2px_#F0A71F]" : "border-[#d5dce8] bg-white text-[#0b1b33] hover:bg-muted dark:border-white/15 dark:bg-card dark:text-white"}`} data-testid={`travel-status-${s}`}>
                  <Icon className={`h-[18px] w-[18px] shrink-0 sm:h-5 sm:w-5 ${on ? "text-[#F0A71F]" : "text-[#0b1b33] dark:text-white"}`} strokeWidth={2.2} />
                  <span className="text-left sm:whitespace-nowrap">{s === "veteran" ? "Veteran or retiree" : "Active duty, Guard or Reserve"}</span>
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 rounded-full bg-[#eef2f8] p-1 sm:flex dark:bg-white/5" role="tablist" aria-label="Search">
            {([{ k: "flights", t: "Flights", I: Plane }, { k: "hotels", t: "Hotels", I: BedDouble }] as const).map(({ k, t, I }) => {
              const on = tab === k;
              return (
                <button key={k} type="button" role="tab" aria-selected={on} onClick={() => pickTab(k)} className={`flex items-center justify-center gap-2 rounded-full px-5 py-1.5 text-[14.5px] font-bold transition-colors ${on ? "bg-white text-[#0b2f63] shadow-[0_1px_3px_rgba(11,27,51,0.18)] dark:bg-card dark:text-white" : "text-[#5b6678] hover:text-[#0b1b33] dark:text-white/60"}`} data-testid={`travel-tab-${k}`}>
                  <I className="h-4 w-4" /> {t}
                </button>
              );
            })}
          </div>
          </div>
          {tab === "hotels" ? <HotelFields h={hotels} status={status} /> : (
          <form onSubmit={(e) => { e.preventDefault(); go(); }} data-testid="travel-trip">
          <div className="mt-3.5 inline-flex rounded-lg border border-[#d5dce8] p-0.5 dark:border-white/15" role="radiogroup" aria-label="Trip">
            {([["round", "Round trip"], ["one", "One way"]] as const).map(([k, t]) => (
              <button key={k} type="button" role="radio" aria-checked={way === k} onClick={() => setWay(k)} className={`rounded-md px-3.5 py-1.5 text-[13.5px] font-bold transition-colors ${way === k ? "bg-[#0b2f63] text-white" : "text-[#33425a] hover:bg-muted dark:text-white/70"}`} data-testid={`travel-way-${k}`}>{t}</button>
            ))}
          </div>
          {/* One row on a wide screen; From–To over the dates on a narrower one; stacked on a phone. */}
          <div className="mt-2.5 flex flex-col gap-2.5 group-data-[wide=true]/travel:flex-row group-data-[wide=true]/travel:items-stretch">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-stretch group-data-[wide=true]/travel:min-w-0 group-data-[wide=true]/travel:flex-1">
              <Field label="From" icon={MapPin} className="sm:min-w-0 sm:flex-[1.08]"><PlaceInput mode="flight" aria="From" value={fromText} onText={setFromText} onPick={(p) => { const t = placeText(p); setFromText(t); setFromPick({ text: t, code: placeCodes(p).join(",") }); }} onLeave={() => fromPick?.text !== fromText && from && airportName(from) !== from && setFromText(label(from))} placeholder="City or airport" className="w-full min-w-0 bg-transparent text-[17px] font-bold outline-none placeholder:font-normal placeholder:text-muted-foreground sm:text-[18px]" testid="travel-from" /></Field>
              <button type="button" aria-label="Swap From and To" onClick={() => { setFromText(toText); setToText(fromText); setFromPick(toPick); setToPick(fromPick); }} className="hidden h-[34px] w-[34px] shrink-0 items-center justify-center self-center rounded-full border border-[#d5dce8] bg-white text-[#0b1b33] shadow-[0_1px_2px_rgba(11,27,51,0.08)] hover:bg-muted sm:flex dark:border-white/15 dark:bg-card dark:text-white"><ArrowLeftRight className="h-4 w-4" strokeWidth={2.4} /></button>
              <Field label="To" icon={MapPin} className="sm:min-w-0 sm:flex-1"><PlaceInput mode="flight" aria="To" value={toText} onText={setToText} onPick={(p) => { const t = placeText(p); setToText(t); setToPick({ text: t, code: placeCodes(p).join(",") }); }} onLeave={() => toPick?.text !== toText && to && airportName(to) !== to && setToText(label(to))} placeholder="City or airport" className="w-full min-w-0 bg-transparent text-[17px] font-bold outline-none placeholder:font-normal placeholder:text-muted-foreground sm:text-[18px]" testid="travel-to" /></Field>
            </div>
            <div className={`grid gap-2.5 sm:flex sm:items-stretch ${way === "one" ? "grid-cols-1" : "grid-cols-2"}`}>
              <DateField label="Depart" aria="Leave" value={leave} min={todayEt()} onChange={(v) => { setLeave(v); if (back && v > back) setBack(""); }} testid="travel-leave" />
              {way === "round" && <DateField label="Return" aria="Back" value={back} min={leave || todayEt()} onChange={setBack} testid="travel-back" />}
              <button type="submit" disabled={!ready || search.isPending} className={`${way === "round" ? "col-span-2" : ""} flex items-center justify-center gap-2.5 whitespace-nowrap rounded-xl px-6 py-3.5 text-[18px] font-bold text-[#0b1b33] shadow-[0_8px_18px_-8px_rgba(240,167,31,0.95)] transition-colors hover:brightness-95 disabled:opacity-60 sm:flex-1 sm:py-0 sm:text-[19px] group-data-[wide=true]/travel:w-[178px] group-data-[wide=true]/travel:flex-none`} style={{ background: GOLD }} data-testid="travel-find">
                {search.isPending ? <><Loader2 className="h-5 w-5 animate-spin" /> Finding flights</> : <><Search className="h-[22px] w-[22px]" strokeWidth={2.6} /> Find Flights</>}
              </button>
            </div>
          </div>
          {(formError || search.error) && <p className="px-1 pt-2 text-[13px] font-medium text-[#b42318]">{formError || (search.error as Error).message}</p>}
          </form>
          )}
        </div>
      </div>

      {tab === "hotels" ? <HotelsBody h={hotels} status={status} /> : <>
      <Banner testid="travel-banner">Military savings vary by airline. Compare fares, baggage perks, and&nbsp;eligibility.</Banner>

      {search.isPending && (
        <div className="mt-4 flex items-center justify-center gap-2 rounded-2xl border border-border bg-card px-4 py-10 text-center text-[14px] text-muted-foreground text-balance" data-testid="travel-loading">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> Finding flights and each airline's perk for you. This can take up to half a&nbsp;minute.
        </div>
      )}

      {searched && loaded.length > 0 && <Benefits results={loaded} perks={data?.perks ?? []} status={trip.status} />}

      {/* What came back from the calls, or the offer to make them. */}
      {searched && loaded.length > 0 && (pending.length > 0 || finished.length > 0 || (trip.status === "active" && toCall.length > 0)) && (
        <div className="mt-4">
          {pending.length > 0 ? (
            <Waiting calls={pending} live={callsLive} />
          ) : finished.length > 0 ? (
            <CallReport calls={finished} trip={trip} results={loaded} />
          ) : (
            <CallOffer airlines={toCall.map((r) => airlineName(r.iata, r.airline))} live={callsLive} picking={picking} onStart={() => startPicking()} />
          )}
        </div>
      )}

      {searched && (
        <div className="mt-5 rounded-[20px] border border-[#dfe4ec] bg-card shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:border-white/10" data-testid="travel-results">
          <div className="flex flex-col gap-3 px-4 pb-3.5 pt-4 sm:px-6 sm:pt-5">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-5 gap-y-0.5">
              <h2 className="text-[20px] font-bold text-[#0b1b33] sm:text-[21px] dark:text-white" style={HEAD}>Flight Results</h2>
              <p className="text-[13.5px] text-[#4a5568] dark:text-white/60">{loaded.length ? [filtered ? `${results.length} of ${loaded.length} flights` : `${loaded.length} ${loaded.length === 1 ? "flight" : "flights"}`, sort === "deal" ? "best deal first" : "cheapest first", trip.return ? "round trip" : "one way", "1 traveler"].join(" • ") : "No flights found."}</p>
            </div>
            {loaded.length > 0 && (
              // Stops and Airlines filter the flights already loaded; on a phone they sit behind one Filters button.
              <div className="flex flex-wrap items-center gap-2.5 sm:justify-between" data-testid="travel-filter-bar">
                <button type="button" onClick={() => setFiltersOpen(!filtersOpen)} aria-expanded={filtersOpen} className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-[14.5px] font-semibold sm:hidden ${filtered ? "border-[#0b2f63] bg-[#0b2f63] text-white" : "border-[#d5dce8] bg-card text-[#0b1b33] dark:border-white/15 dark:text-white"}`} data-testid="travel-filters"><SlidersHorizontal className="h-4 w-4" /> Filters{filtered ? ` (${(stops !== "any" ? 1 : 0) + (airlines.length ? 1 : 0)})` : ""}</button>
                <div className={`${filtersOpen ? "flex" : "hidden"} w-full flex-col gap-2.5 sm:flex sm:w-auto sm:flex-row sm:items-center`}>
                  <StopsPicker value={stops} onChange={setStops} />
                  <AirlinePicker carriers={carriers} value={airlines} onChange={setAirlines} />
                </div>
                <div className="grid w-full grid-cols-2 items-center gap-2 sm:flex sm:w-auto sm:gap-2.5">
                  <span className="hidden text-[14px] text-[#4a5568] sm:inline dark:text-white/60">Sort by:</span>
                  <Select label="Sort" value={sort} onChange={(v) => setSort(v as "deal" | "price")} testid="travel-sort" options={[["deal", "Best deal for you"], ["price", "Lowest price"]]} />
                  <Select label="Checked bags" value={String(bags)} onChange={(v) => setBags(Number(v))} testid="travel-bags" options={[["0", "No checked bags"], ["1", "1 checked bag"], ["2", "2 checked bags"]]} />
                </div>
              </div>
            )}
          </div>
          {results.length === 0 && filtered ? (
            <p className="border-t border-border px-4 py-8 text-center text-sm text-muted-foreground" data-testid="travel-no-match">No flights match. <button type="button" onClick={clearFilters} className="font-semibold text-[#053877] underline underline-offset-2 dark:text-white">Show all</button></p>
          ) : results.length === 0 ? (
            <p className="border-t border-border px-4 py-8 text-center text-sm text-muted-foreground text-balance">No flights came back for those days. Try a day either side, or a nearby&nbsp;airport.</p>
          ) : (
            <div className="pb-2">
              {/* The top row gets the gold border (target v2): the best deal, or the cheapest when sorted by price. */}
              {shownKnown.length > 0 && <div className="px-2 pb-2 sm:px-3">{row(shownKnown[0], true)}</div>}
              <div className="divide-y divide-border border-t border-border">{shownKnown.slice(1).map((x) => row(x))}</div>
              {shownUnknown.length > 0 && (
                <>
                  <p className="border-y border-border bg-muted/40 px-4 py-1.5 text-[12px] font-medium text-muted-foreground sm:px-5">Bag fees aren't listed for these airlines yet, so they're sorted by&nbsp;fare</p>
                  <div className="divide-y divide-border">{shownUnknown.map((x) => row(x))}</div>
                </>
              )}
            </div>
          )}
          {!all && results.length > SHOWN && (
            <button type="button" onClick={() => setAll(true)} className="w-full rounded-b-2xl border-t border-border py-2.5 text-[13px] font-semibold text-[#053877] hover:bg-muted dark:text-white">Show all {results.length} flights</button>
          )}
        </div>
      )}

      {!trip && !search.isPending && (allPerks.data?.perks.length ?? 0) > 0 && <Benefits results={[]} perks={allPerks.data!.perks} status={status} overview />}

      {!trip && !search.isPending && example.data?.checkedAt && exRows.length > 0 && (
        <div className="mt-5 rounded-[20px] border border-[#dfe4ec] bg-card shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:border-white/10" data-testid="travel-example">
          <div className="flex flex-col gap-2.5 px-4 pb-3.5 pt-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:pt-5">
            <p className="text-[15px] font-semibold text-[#0b1b33] text-balance dark:text-white" data-testid="travel-example-head">Example: {placeName(example.data.from)} → {placeName(example.data.to)} · {dayRange(example.data.depart, example.data.return)} · {checkedLabel(example.data.checkedAt)}</p>
            <button type="button" onClick={() => fillFromExample(example.data!)} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full border-[1.5px] border-[#0b2f63] bg-white px-5 py-2 text-[14px] font-bold text-[#0b2f63] hover:bg-[#eef4ff] dark:bg-transparent dark:text-white" data-testid="travel-example-use"><Search className="h-4 w-4" strokeWidth={2.6} /> Search this route</button>
          </div>
          <div className="divide-y divide-border border-t border-border">
            {exRows.map((r) => <FlightRow key={r.i} r={r} best={false} searchedFrom={example.data!.from} searchedTo={example.data!.to} status={status} phoneFare={null} tp={truePrice(r.price!, r.perk, bags, status)} bags={bags} open={exOpen === r.i} onOpen={() => setExOpen(exOpen === r.i ? null : r.i)} />)}
          </div>
        </div>
      )}

      {!trip && !search.isPending && (
        <div className="mt-4 grid gap-3 sm:grid-cols-3" data-testid="travel-how">
          {[
            { t: "Your perk on every flight", d: "Free bags, WeSalute codes and military fares, for your status, airline by airline." },
            { t: "We call when it's phone-only", d: "Some military fares aren't online. We ask the airline and tell you if it beats the web price." },
            { t: "You book with the airline", d: "Every flight links to the airline's own site or phone line. We never book or pay for you." },
          ].map((x) => (
            <div key={x.t} className="rounded-2xl border border-border bg-card px-4 py-3 sm:py-4">
              <p className="text-[15px] font-semibold text-balance">{x.t}</p>
              <p className="mt-1 text-[13px] text-muted-foreground text-balance">{x.d}</p>
            </div>
          ))}
        </div>
      )}

      {otherTrips.length > 0 && (
        <div className="mt-6">
          <h2 className="mb-2 text-[13px] font-semibold text-muted-foreground">Trips we've called about</h2>
          <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {otherTrips.map((g) => {
              const f = g[0].flight;
              const open = g.some((c) => c.status === "waiting" || c.status === "calling");
              const best = bestOf(g);
              const past = f.depart < todayEt();
              return (
                <button key={g[0].id} type="button" disabled={past} onClick={() => showTrip(f, g[0].traveler)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-muted disabled:cursor-default disabled:hover:bg-transparent">
                  <Plane className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{airportName(f.from)} → {airportName(f.to)} · {ymdNice(f.depart)}</span>
                  <span className={`shrink-0 text-[12px] font-semibold ${open ? "text-[#8a5a00] dark:text-[#F0A71F]" : best ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`}>
                    {open ? (callsLive ? "Calling" : "Saved") : best ? `${best.airline} ${money(best.fare)} by phone` : "Web fare is better"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {picking && searched && (
        <PickBar n={picks.length} airlines={pickAirlines} live={callsLive} confirming={confirming} pending={askCalls.isPending} error={askCalls.error ? (askCalls.error as Error).message : ""}
          onNext={() => { askCalls.reset(); setConfirming(true); }} onBack={() => setConfirming(false)} onCancel={stopPicking}
          onSend={() => askCalls.mutate(picks.map((i) => ({ searchId: data!.searchId, i })))} />
      )}
      {picking && searched && <div className="h-28" aria-hidden />}

      <p className="mt-4 text-center text-[12px] text-muted-foreground text-balance">{trip ? <>You book with the airline. We never book or pay for you, and fares can change until you&nbsp;do.</> : <>Fares can change until you&nbsp;book.</>}</p>
      </>}
    </section>
  );
}

/** Stops: Any | Nonstop | 1 stop or fewer (the most stops on either leg). Solid when picked. */
function StopsPicker({ value, onChange }: { value: "any" | "0" | "1"; onChange: (v: "any" | "0" | "1") => void }) {
  return (
    <div className="flex rounded-lg border border-[#d5dce8] p-0.5 dark:border-white/15" role="radiogroup" aria-label="Stops" data-testid="travel-stops">
      {([["any", "Any"], ["0", "Nonstop"], ["1", "1 stop or fewer"]] as const).map(([k, t]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)} className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-[13.5px] font-semibold transition-colors ${value === k ? "bg-[#0b2f63] text-white" : "text-[#33425a] hover:bg-muted dark:text-white/70"}`} data-testid={`travel-stops-${k}`}>{t}</button>
      ))}
    </div>
  );
}

/** Airlines: real checkboxes, each airline's mark and its count, only the airlines in these results. None ticked = all. */
function AirlinePicker({ carriers, value, onChange }: { carriers: { iata: string; name: string; n: number }[]; value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [open]);
  const total = carriers.reduce((n, c) => n + c.n, 0);
  const shown = !value.length ? "All airlines" : value.length === 1 ? carriers.find((c) => c.iata === value[0])?.name ?? "1 airline" : `${value.length} airlines`;
  const row = "flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-[14px] hover:bg-muted";
  const tick = "h-[18px] w-[18px] shrink-0 cursor-pointer accent-[#0b2f63]";
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={`flex w-full items-center gap-2 rounded-lg border py-2 pl-3.5 pr-3 text-[14.5px] font-medium sm:w-auto ${value.length ? "border-[#0b2f63] bg-[#0b2f63] text-white" : "border-[#d5dce8] bg-card dark:border-white/15"}`} data-testid="travel-airlines">
        <Plane className="h-4 w-4 shrink-0" /> <span className="flex-1 truncate text-left sm:max-w-[180px]">{shown}</span> <ChevronDown className="h-4 w-4 shrink-0" />
      </button>
      {open && (
        <div className="absolute left-0 z-30 mt-1.5 w-full min-w-[270px] rounded-xl border border-border bg-card p-1.5 shadow-[0_16px_40px_-12px_rgba(11,27,51,0.35)]" role="group" aria-label="Airlines" data-testid="travel-airlines-menu">
          <label className={row}><input type="checkbox" checked={!value.length} onChange={() => onChange([])} className={tick} /><span className="flex-1 font-semibold">All airlines</span><span className="tabular-nums text-muted-foreground">{total}</span></label>
          <div className="mx-2.5 my-1 border-t border-border" />
          {carriers.map((c) => {
            // As on the rows: the airline's symbol beside its name, else its wordmark (it says the name), else initials.
            const mark = airlineMark(c.iata);
            const word = airlineLogo(c.iata);
            return (
              <label key={c.iata} className={row} data-testid={`travel-airline-${c.iata}`}>
                <input type="checkbox" checked={value.includes(c.iata)} onChange={(e) => onChange(e.target.checked ? [...value, c.iata] : value.filter((x) => x !== c.iata))} className={tick} />
                {mark ? <><span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-[#e3e8f0]"><BrandLogo src={mark} name={c.iata} color={airlineColor(c.iata)} className="h-full w-full" /></span><span className="min-w-0 flex-1 truncate">{c.name}</span></>
                  : word ? <span className="flex h-7 min-w-0 flex-1 items-center"><BrandLogo src={word} name={c.name} color={airlineColor(c.iata)} className="h-[18px] w-auto max-w-[120px]" textClass="text-[14px] font-bold" /></span>
                  : <><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white" style={{ background: airlineColor(c.iata) }}>{c.iata}</span><span className="min-w-0 flex-1 truncate">{c.name}</span></>}
                <span className="tabular-nums text-muted-foreground">{c.n}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** A round badge in the airline's colour with its two-letter code (no logo). */
export function Tile({ code }: { code: string }) {
  return <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[13px] font-bold text-white shadow-sm" style={{ background: airlineColor(code) }}>{code}</span>;
}

/**
 * Verified Military Benefits by Airline (Andrew, 26 Nov): only for the status picked, only airlines in the results
 * (plus up to two standouts the server sends, Breeze and Avelo, for veterans). Each card: the name in the airline's
 * colour, a gold rule, the benefit, how to claim it and where we checked.
 */
function Benefits({ results, perks, status, overview = false }: { results: Result[]; perks: Perk[]; status: TravelerStatus; /** Before any search: every airline with a benefit for this status (Andrew, 29 Nov: "look a little bit more live"). */ overview?: boolean }) {
  // On a phone, three cards then "Show all", so the flights aren't six cards down.
  const [more, setMore] = useState(false);
  const seen = new Map<string, Perk>();
  for (const r of results) if (r.perk && !seen.has(r.iata)) seen.set(r.iata, r.perk);
  if (overview) for (const p of perks) if (p.flying && !seen.has(p.iata)) seen.set(p.iata, p);
  const has = (p: Perk) => { const t = perkTags(p, status); return !!t && (t.phone || !!t.fare || !!t.bags); };
  const here = Array.from(seen.values()).filter(has);
  const away = status === "veteran" && !overview ? perks.filter((p) => !seen.has(p.iata) && has(p)).slice(0, 2) : [];
  // Only what someone gets (Andrew, 29 Nov): in the veteran view, the airlines here whose perk is active duty only.
  const adOnly = status === "veteran" ? Array.from(seen.values()).filter((p) => p.flying && !has(p)).map((p) => ({ name: airlineName(p.iata, p.airline), t: activeOnly(p.iata) })).filter((x) => x.t) : [];
  const adBags = adOnly.filter((x) => /free bag/i.test(x.t)).map((x) => x.name);
  const adOther = adOnly.filter((x) => !/free bag/i.test(x.t)).map((x) => x.name);
  if (!here.length && !away.length && !adOnly.length) return null;
  const cards = [...here.map((p) => ({ p, off: false })), ...away.map((p) => ({ p, off: true }))];
  const newest = cards.map((c) => c.p.lastVerified ?? "").sort().pop();
  return (
    <div className="mt-6" data-testid="travel-benefits">
      <div className="flex flex-col gap-1 group-data-[wide=true]/travel:flex-row group-data-[wide=true]/travel:items-center group-data-[wide=true]/travel:justify-between group-data-[wide=true]/travel:gap-4">
        <h2 className="flex items-center gap-2.5 text-[19px] font-bold text-[#0b1b33] sm:text-[21px] dark:text-white" style={HEAD}><TagIcon className="h-6 w-6 shrink-0 -scale-x-100" style={{ color: GOLD }} strokeWidth={2.2} /> Verified Military Benefits by&nbsp;Airline</h2>
        {newest && <p className="flex items-center gap-2 text-[12.5px] text-[#33425a] dark:text-white/60"><ShieldCheck className="h-[18px] w-[18px] shrink-0" style={{ color: GOLD }} /> Benefits are based on each airline's published program (checked {checkedOn(newest)}).</p>}
      </div>
      {cards.length > 0 && (
        <div className="mt-3.5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {cards.map(({ p, off }, k) => {
            const t = perkTags(p, status)!;
            const site = airlineSite(p.iata);
            const name = airlineName(p.iata, p.airline);
            return (
              <div key={p.iata} className={`${k >= (overview ? 6 : 3) && !more ? "hidden" : k >= 3 && !more ? "hidden md:flex" : "flex"} min-h-[76px] items-center gap-4 rounded-2xl border border-[#dfe4ec] bg-card px-4 py-3 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:border-white/10`} data-testid={`benefit-${p.iata}`}>
                {/* As the rows do: the airline's symbol where we have one (American's wordmark reads as plain text, PM 29 Nov), else its wordmark. */}
                <span className="flex w-[118px] shrink-0 items-center justify-center">{airlineMark(p.iata)
                  ? <span className="flex h-[52px] w-[52px] items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-[#e3e8f0]"><BrandLogo src={airlineMark(p.iata)} name={name} color={airlineColor(p.iata)} className="h-full w-full" /></span>
                  : <BrandLogo src={airlineLogo(p.iata)} name={name} color={airlineColor(p.iata)} className="h-[34px] max-w-[118px]" />}</span>
                <span className="h-12 w-[2px] shrink-0 self-center rounded-full" style={{ background: GOLD }} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><p className="text-[15px] font-bold leading-tight text-[#0b1b33] dark:text-white">{name}</p>{off && <span className="whitespace-nowrap rounded-full bg-muted px-2 py-px text-[11px] font-medium text-muted-foreground">Not on this route</span>}</div>
                  <p className="mt-0.5 text-[14px] leading-snug text-[#33425a] dark:text-white/75">{[t.phone ? "Military fare by phone" : t.fare, t.bags].filter(Boolean).join(" · ")}</p>
                  {p.claim?.line && <p className="mt-1 text-[11.5px] leading-snug text-muted-foreground"><span className="font-semibold text-foreground/80">How to claim:</span> {p.claim.line}{membershipLabel(p.claim.membership) && <span className="ml-1 inline-block rounded-full bg-[#eef4ff] px-1.5 py-px text-[10.5px] font-semibold text-[#053877] dark:bg-white/10 dark:text-white">{membershipLabel(p.claim.membership)}</span>}</p>}
                  {p.bookingUrl && <a href={p.bookingUrl} target="_blank" rel="noopener noreferrer" className="mt-0.5 inline-block text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground">Source: {site ?? "the airline's page"}</a>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {cards.length > 3 && !more && <button type="button" onClick={() => setMore(true)} className={`mt-2 w-full rounded-xl border border-border bg-card py-2 text-[13px] font-semibold text-[#053877] dark:text-white ${overview && cards.length > 6 ? "" : "md:hidden"}`} data-testid="travel-benefits-more">Show all {cards.length} airlines</button>}
      {adOnly.length > 0 && <p className="mt-2 text-[12px] text-muted-foreground" data-testid="travel-active-only">Active duty only: {[adBags.length ? `free bags on ${list(adBags)}` : "", adOther.length ? `military perks on ${list(adOther)}` : ""].filter(Boolean).join("; ")}.</p>}
    </div>
  );
}

function LegLine({ icon: Icon, leg, prefix, back }: { icon: typeof PlaneTakeoff; leg: Leg; prefix?: string; back?: boolean }) {
  const stops = leg.stops === 0 ? "Nonstop" : `${leg.stops} ${leg.stops === 1 ? "stop" : "stops"}${leg.layovers?.length ? `, ${leg.layovers.map((l) => l.airport).join(", ")}` : ""}`;
  const nextDay = leg.arrival_time.slice(0, 10) > leg.departure_time.slice(0, 10);
  return (
    <div className="flex items-start gap-3">
      <Icon className={`mt-0.5 h-[18px] w-[18px] shrink-0 text-[#0b1b33] dark:text-white/80 ${back ? "-scale-x-100" : ""} rotate-[-8deg]`} strokeWidth={1.7} />
      <div className="min-w-0 leading-tight">
        <p className="whitespace-nowrap text-[15px] font-bold tabular-nums text-[#0b1b33] dark:text-white">{clock(leg.departure_time)} – {clock(leg.arrival_time)}{nextDay ? <sup className="ml-0.5 text-[10px] text-muted-foreground">+1</sup> : null}</p>
        <p className="mt-0.5 truncate text-[13px] text-[#4a5568] dark:text-white/60">{prefix}{stops}{leg.duration_minutes ? ` • ${dur(leg.duration_minutes)}` : ""}</p>
      </div>
    </div>
  );
}

function FlightRow({ r, best, badge, searchedFrom, searchedTo, status, phoneFare, call: c, tp, bags, open, onOpen, onAsk, pick }: { r: Result; best: boolean; badge?: boolean; searchedFrom: string; searchedTo: string; status: TravelerStatus; phoneFare: number | null; call?: CallView; tp: ReturnType<typeof truePrice> | null; bags: number; open: boolean; onOpen: () => void;
  /** "Call for military price" starts picking with this flight ticked. */ onAsk?: () => void;
  /** While picking: this flight's checkbox ("full" once 3 others are ticked). */ pick?: { on: boolean; full: boolean; toggle: () => void } }) {
  const name = airlineName(r.iata, r.airline);
  const site = airlineSite(r.iata);
  const desk = deskOf(r.iata);
  const t = perkTags(r.perk, status);
  const o = r.outbound;
  // A metro search ("DCA,IAD,BWI") says which airports this flight really uses; a one-airport search only when it differs.
  const metro = searchedFrom.includes(",") || searchedTo.includes(",");
  const fromOther = metro && o.departure_airport && o.arrival_airport ? `${o.departure_airport} → ${o.arrival_airport} · ` : o.departure_airport && o.departure_airport !== searchedFrom ? `From ${o.departure_airport} · ` : "";
  const fare = phoneFare ?? r.price;
  const pop = useRef<HTMLDivElement>(null);
  // Close the popover on a click anywhere else or Escape.
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (pop.current && !pop.current.contains(e.target as Node)) onOpen(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onOpen(); };
    const id = setTimeout(() => document.addEventListener("click", off), 0);
    document.addEventListener("keydown", esc);
    return () => { clearTimeout(id); document.removeEventListener("click", off); document.removeEventListener("keydown", esc); };
  }, [open, onOpen]);
  // The fare tag: what we heard on a call, else the phone-only fare, else a real discount, else none. Never a guessed price.
  const quoted = c?.status === "done" && c.report?.available === "yes" ? c.report.militaryFare : null;
  const fareTag = c?.status === "done"
    ? quoted != null ? <Tag tone={phoneFare != null ? "green" : "grey"}>Military fare {money(quoted)} by phone</Tag>
      : <Tag tone="grey">{c.report?.available === "no" ? "We asked: the web fare is best" : "Airline couldn't say"}</Tag>
    : c?.status === "failed" ? <Tag tone="grey">We couldn't get an answer</Tag>
    : c ? <Tag tone="amber">We're asking for the military fare</Tag>
    : t?.phone ? (onAsk ? <button type="button" onClick={onAsk} className="rounded-full" data-testid={`ask-${r.iata}`}><Tag tone="amber">Call for military price</Tag></button> : <Tag tone="amber">Call for military price</Tag>)
    : t?.fare ? <Tag tone="green">{t.fare}</Tag>
    : null;
  // Only what they get, never a "No …" (Andrew, 29 Nov: "Just put either 'active duty available' and 'free bags'"). A
  // veteran on an airline whose perk is active duty only sees what active duty gets, as information.
  const ad = status === "veteran" && !t?.fare && !t?.phone && !t?.bags && !c ? activeOnly(r.iata) : "";
  const freeBags = !!tp?.lines.some((l) => l.free);
  const sub = phoneFare != null ? "military fare, by phone" : !tp ? "" : tp.total == null ? "+ bags (fee not listed)" : tp.total !== fare && bags > 0 ? `with ${bags} ${bags === 1 ? "bag" : "bags"}` : freeBags && t?.member ? "bags free with WeSalute+" : freeBags ? "bags included" : "";
  const button = "inline-flex w-full min-w-0 flex-none items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 py-2.5 text-[13.5px] font-bold sm:w-[226px] sm:shrink-0";
  const mark = airlineMark(r.iata);
  const word = airlineLogo(r.iata);
  return (
    <div className={`relative px-4 py-4 sm:px-6 ${best ? "rounded-[18px] border-2 bg-white dark:bg-[#F0A71F]/5" : ""}`} style={best ? { borderColor: GOLD } : undefined} data-testid={`flight-${r.iata}`}>
      {best && badge && <span className="absolute -top-2.5 left-5 rounded-full px-2 py-px text-[11px] font-bold text-[#1a1200]" style={{ background: GOLD }}>Best deal for you</span>}
      {pick && (
        <label className={`mb-3 flex w-fit cursor-pointer flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-lg border px-3 py-2 text-[14px] font-semibold ${pick.on ? "border-[#0b2f63] bg-[#0b2f63] text-white" : "border-[#c9d3e3] text-[#0b2f63] dark:text-white"} ${pick.full ? "cursor-not-allowed opacity-60" : ""}`} data-testid={`pick-${r.i}`}>
          <input type="checkbox" checked={pick.on} disabled={pick.full} onChange={pick.toggle} className="h-[18px] w-[18px] cursor-pointer accent-white disabled:cursor-not-allowed" />
          Ask about this flight
          {pick.full && <span className="text-[12.5px] font-normal text-muted-foreground">Up to 3. Uncheck one to swap.</span>}
        </label>
      )}
      {/* Target v2, left to right: the airline, its legs | the tags and Baggage & eligibility | the price, the button. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-[168px_minmax(0,1fr)_auto] md:gap-x-5 md:gap-y-2.5 group-data-[wide=true]/travel:grid-cols-[150px_184px_minmax(0,1fr)_auto] group-data-[wide=true]/travel:items-center">
        <div className="flex items-center gap-3.5 md:row-span-2 md:self-center group-data-[wide=true]/travel:row-span-1">
          {/* The airline's own symbol in a circle beside its name; else its wordmark (it says the name); else initials. */}
          {mark || !word ? <>
            {mark ? <span className="flex h-[46px] w-[46px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-[#e3e8f0]"><BrandLogo src={mark} name={r.iata} color={airlineColor(r.iata)} className="h-full w-full" /></span> : <Tile code={r.iata} />}
            <p className="min-w-0 text-[18px] font-bold leading-tight text-[#0b1b33] dark:text-white">{name}</p>
          </> : <span className="flex h-[46px] items-center rounded-lg bg-white dark:px-2.5"><BrandLogo src={word} name={name} color={airlineColor(r.iata)} className="h-[26px] w-auto max-w-[140px]" textClass="text-[18px] font-bold" /></span>}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:gap-8 md:col-start-2 md:row-start-1 md:flex-col md:gap-2 md:self-center group-data-[wide=true]/travel:border-r group-data-[wide=true]/travel:border-[#e3e8f0] group-data-[wide=true]/travel:pr-4 dark:border-white/10">
          <LegLine icon={Plane} leg={o} prefix={fromOther} />
          {r.inbound && <LegLine icon={Plane} leg={r.inbound} back />}
        </div>
        {/* Two tags, never one mixed line: the fare, then the bags. Then the full story behind one link. */}
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 md:col-span-2 md:col-start-2 md:row-start-2 group-data-[wide=true]/travel:col-span-1 group-data-[wide=true]/travel:col-start-3 group-data-[wide=true]/travel:row-start-1">
          {r.perk && !r.perk.flying ? <Tag tone="grey">Not flying</Tag> : <>{fareTag}{t?.bags && <Tag tone="green">{t.bags}</Tag>}{ad && <Tag tone="info">{ad}</Tag>}</>}
          <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(); }} aria-expanded={open} className="inline-flex items-center gap-2 whitespace-nowrap text-[14px] font-medium text-[#0b1b33] hover:text-[#053877] dark:text-white/85" data-testid={`baggage-${r.iata}`}>
            <Luggage className="h-5 w-5" strokeWidth={1.8} /> Baggage &amp; eligibility <Info className="h-[18px] w-[18px]" strokeWidth={1.8} />
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 sm:flex-nowrap sm:gap-5 md:col-start-3 md:row-start-1 md:justify-end md:self-center group-data-[wide=true]/travel:col-start-4 group-data-[wide=true]/travel:border-l group-data-[wide=true]/travel:border-[#e3e8f0] group-data-[wide=true]/travel:pl-5 dark:border-white/10">
          <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(); }} disabled={!tp} className="shrink-0 text-left leading-tight sm:min-w-[96px] md:w-[100px] md:text-center" data-testid={`price-${r.iata}`}>
            <span className="block whitespace-nowrap text-[27px] font-bold tabular-nums text-[#0b1b33] sm:text-[29px] dark:text-white" style={HEAD}>{fare == null ? "—" : money(tp?.total ?? fare)}</span>
            <span className="block whitespace-nowrap text-[14px] text-[#4a5568] dark:text-white/60">{r.inbound ? "round trip" : "one way"}</span>
            {sub && <span className="block whitespace-nowrap text-[11.5px] font-medium text-[#053877] dark:text-white/80">{sub}</span>}
          </button>
          {phoneFare != null && desk ? (
            <a href={`tel:${desk.tel}`} className={`${button} bg-emerald-600 text-white hover:bg-emerald-700`}><Phone className="h-4 w-4" /> {desk.phone}</a>
          ) : r.perk?.phoneOnly && status !== "active" && desk ? (
            <a href={`tel:${desk.tel}`} className={`${button} border-2 border-[#c7d7f2] text-[#053877] hover:bg-[#eef4ff] dark:text-white`} data-testid={`book-${r.iata}`}><Phone className="h-4 w-4" /> Book by phone {desk.phone}</a>
          ) : (
            <a href={r.url} target="_blank" rel="noopener noreferrer" className={`${button} border-[1.5px] border-[#b9cbe8] bg-white text-[#0b3a78] shadow-[0_1px_2px_rgba(11,27,51,0.06)] hover:bg-[#eef4ff] dark:bg-transparent dark:text-white`} data-testid={`book-${r.iata}`}>
              <span className="truncate">Book on {site ?? "the airline's site"}</span> <ExternalLink className="h-4 w-4 shrink-0" />
            </a>
          )}
        </div>
      </div>
      {open && (
        <div ref={pop} onClick={(e) => e.stopPropagation()} className="z-20 mt-3 rounded-xl border border-border bg-card p-4 text-[13px] shadow-[0_16px_40px_-12px_rgba(11,27,51,0.35)] md:absolute md:left-[190px] md:top-[calc(100%-10px)] md:mt-0 md:w-[420px] group-data-[wide=true]/travel:left-[440px]" role="dialog" aria-label={`Baggage and eligibility: ${name}`} data-testid={`price-detail-${r.iata}`}>
          <div className="flex items-start justify-between gap-2">
            <p className="flex items-center gap-2 text-[14px] font-bold"><Luggage className="h-4 w-4" /> Baggage &amp; Eligibility – {name}</p>
            <button type="button" onClick={onOpen} aria-label="Close"><X className="h-4 w-4 text-muted-foreground" /></button>
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 marker:text-muted-foreground">
            <li><b>Military fare:</b> {quoted != null ? `${money(quoted)} by phone, quoted on our call.` : t?.phone ? "by phone only, for active duty, Guard and Reserve. It isn't online." : t?.fare ? `${t.fare}.` : `none for ${whoFor(status)}.`}</li>
            <li><b>Free baggage:</b> {t?.bags ? `${t.bags}.` : `none for ${whoFor(status)}.`}{r.perk?.bagFees && (r.perk.bagFees.first != null || r.perk.bagFees.second != null) ? ` Standard fees: ${r.perk.bagFees.first != null ? `${money(r.perk.bagFees.first)} first bag` : ""}${r.perk.bagFees.first != null && r.perk.bagFees.second != null ? ", " : ""}${r.perk.bagFees.second != null ? `${money(r.perk.bagFees.second)} second` : ""}.` : r.perk ? " Standard bag fees aren't listed yet." : ""}</li>
            <li><b>Who it's for:</b> this is what {name} offers {whoFor(status)}. {status === "veteran" ? "Active duty" : "Veterans"} can get something different; switch above to see it.</li>
            {r.perk?.claim?.line && t && (t.fare || t.bags || t.phone) && <li><b>How to claim:</b> {r.perk.claim.line}{membershipLabel(r.perk.claim.membership) ? ` (${membershipLabel(r.perk.claim.membership)})` : ""}.</li>}
            {r.perk?.stacking && !/^Not (stated|applicable)\.?$/i.test(r.perk.stacking.trim()) && (t?.fare || t?.bags) && <li><b>Combines with:</b> {r.perk.stacking}</li>}
          </ul>
          {tp && (
            <dl className="mt-3 space-y-1 rounded-lg bg-muted/50 px-3 py-2">
              {tp.lines.map((l) => <div key={l.label} className="flex justify-between gap-3"><dt className="text-muted-foreground">{l.label}{l.label === "Fare" && phoneFare != null ? " (military, by phone)" : ""}</dt><dd className={`font-medium tabular-nums ${l.free ? "text-emerald-700 dark:text-emerald-400" : l.value === "Fee not listed" ? "text-muted-foreground" : ""}`}>{l.value}</dd></div>)}
              <div className="flex justify-between gap-3 border-t border-border pt-1 font-semibold"><dt>Your price</dt><dd className="tabular-nums">{tp.total != null ? money(tp.total) : `${money(fare!)} + bags`}</dd></div>
            </dl>
          )}
          {tp?.note && <p className="mt-1.5 text-[11px] text-muted-foreground">{tp.note}</p>}
          {r.perk?.bookingUrl && <a href={r.perk.bookingUrl} target="_blank" rel="noopener noreferrer" className="mt-1.5 block text-[11px] text-muted-foreground underline">Source: {site ?? "the airline's page"}{r.perk.lastVerified ? `, checked ${checkedOn(r.perk.lastVerified)}` : ""}</a>}
        </div>
      )}
    </div>
  );
}

function CallOffer({ airlines, live, picking, onStart }: { airlines: string[]; live: boolean; picking: boolean; onStart: () => void }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-[#F0A71F]/60 bg-[#FFF8E8] p-4 sm:flex-row sm:items-center dark:bg-[#F0A71F]/10" data-testid="travel-call-offer">
      <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F0A71F] text-[#1a1200] sm:flex"><PhoneCall className="h-5 w-5" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-[16px] font-semibold text-balance" style={HEAD}>{picking ? <>Pick up to 3 flights and we'll call for their military&nbsp;fare.</> : <>We can call {list(airlines)} for your military fare and tell you what they&nbsp;quote.</>}</p>
        <p className="text-[13px] text-muted-foreground text-balance">{picking ? "Check “Ask about this flight” on the ones you'd book. Same airline or different ones: we call each airline once." : <>Their military fares aren't online. Our automated caller asks for your flights and reports back here. It never books, pays or gives your&nbsp;details.</>}{live ? "" : " We'll save your trip and call once it's switched on."}</p>
      </div>
      {!picking && (
        <button type="button" onClick={onStart} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[#053877] px-6 py-3 text-[15px] font-semibold text-white" data-testid="travel-call">
          <PhoneCall className="h-4 w-4" /> Have us call
        </button>
      )}
    </div>
  );
}

/** While picking: how many, which airlines we'd call, then a confirm. Stays at the foot of the screen. */
function PickBar({ n, airlines, live, confirming, pending, error, onNext, onBack, onCancel, onSend }: { n: number; airlines: string[]; live: boolean; confirming: boolean; pending: boolean; error: string; onNext: () => void; onBack: () => void; onCancel: () => void; onSend: () => void }) {
  const btn = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 py-2.5 text-[14.5px] font-bold disabled:opacity-50";
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#d5dce8] bg-white/95 px-4 py-3 shadow-[0_-10px_30px_-12px_rgba(11,27,51,0.35)] backdrop-blur dark:border-white/10 dark:bg-[#0b1b33]/95" data-testid="travel-pick-bar">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          {confirming ? <>
            <p className="text-[15.5px] font-bold text-[#0b1b33] text-balance dark:text-white">Call {list(airlines)} about {n === 1 ? "this flight" : `these ${n} flights`}?</p>
            <p className="text-[13px] text-muted-foreground text-balance">{live ? "What they quote shows up here, flight by flight, usually within a few minutes." : "We'll save your trip and call once it's switched on."}</p>
          </> : <>
            <p className="text-[15.5px] font-bold tabular-nums text-[#0b1b33] dark:text-white" data-testid="travel-pick-count">{n} of 3 picked</p>
            <p className="text-[13px] text-muted-foreground text-balance">{n ? `We'll call ${list(airlines)}.` : "Check up to 3 flights, on one airline or several."}</p>
          </>}
          {error && <p className="mt-0.5 text-[13px] font-medium text-[#b42318]" role="alert">{error}</p>}
        </div>
        <div className="grid shrink-0 grid-cols-[auto_1fr] gap-2 sm:flex">
          {confirming ? <>
            <button type="button" onClick={onBack} disabled={pending} className={`${btn} border-[1.5px] border-[#b9cbe8] bg-white text-[#0b3a78] dark:bg-transparent dark:text-white`}>Back</button>
            <button type="button" onClick={onSend} disabled={pending} className={`${btn} bg-[#053877] text-white`} data-testid="travel-pick-send">{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <PhoneCall className="h-4 w-4" />} Yes, call</button>
          </> : <>
            <button type="button" onClick={onCancel} className={`${btn} border-[1.5px] border-[#b9cbe8] bg-white text-[#0b3a78] dark:bg-transparent dark:text-white`} data-testid="travel-pick-cancel">Cancel</button>
            <button type="button" onClick={onNext} disabled={!n} className={`${btn} bg-[#053877] text-white`} data-testid="travel-pick-next"><PhoneCall className="h-4 w-4" /> Call about these</button>
          </>}
        </div>
      </div>
    </div>
  );
}

/** One entry per picked flight (29 Nov: up to 3 flights, and one airline call can cover two of them), in pick order. */
function byFlight(calls: CallView[]): CallView[] {
  return calls.flatMap((c) => (c.flights?.length ? [...c.flights].sort((a, b) => a.rank - b.rank).map((f) => ({ ...c, flight: f.flight, webPrice: f.webPrice ?? c.webPrice, report: f.report })) : [c]))
    .sort((a, b) => (a.flights?.[0]?.rank ?? 0) - (b.flights?.[0]?.rank ?? 0));
}

function Waiting({ calls, live }: { calls: CallView[]; live: boolean }) {
  const names = list(Array.from(new Set([...calls].sort((a, b) => (a.webPrice ?? 1e9) - (b.webPrice ?? 1e9)).map((c) => airlineName(c.iata, c.airline)))));
  const calling = calls.some((c) => c.status === "calling");
  const on = calling || live;
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-border bg-muted/40 p-4" data-testid="travel-waiting">
      {calling ? <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-[#053877] dark:text-white" /> : <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#053877] dark:text-white" />}
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-balance">{on ? `We're calling ${names}` : `Saved: we'll call ${names}`}</p>
        <p className="text-[13px] text-muted-foreground text-balance">{on ? "What they quote shows up here, usually within a few minutes. Some desks are open weekdays only." : "Our automated caller isn't switched on yet. Your trip is saved, and what they quote shows up here once it's on."}</p>
      </div>
    </div>
  );
}

function bestOf(calls: CallView[]): { airline: string; iata: string; fare: number; web: number } | null {
  let best: { airline: string; iata: string; fare: number; web: number } | null = null;
  for (const c of calls) {
    const fare = phoneWin(c);
    if (fare == null || c.webPrice == null) continue;
    if (!best || c.webPrice - fare > best.web - best.fare) best = { airline: airlineName(c.iata, c.airline), iata: c.iata, fare, web: c.webPrice };
  }
  return best;
}

/**
 * What the calls came back with (Andrew, 26 Nov): once a real quote exists, the online fare beside the military fare,
 * and an honest verdict. Our first test call quoted $465 against $129 online, so "the online fare is cheaper" is as
 * likely as a saving.
 */
function CallReport({ calls, trip, results }: { calls: CallView[]; trip: Query; results: Result[] }) {
  const best = bestOf(calls);
  const quoted = calls.filter((c) => c.status === "done" && c.report?.available === "yes" && c.report.militaryFare != null && c.webPrice != null);
  // The one to show side by side: the saving if there is one, else the closest quote.
  const shown = best ? calls.find((c) => c.iata === best.iata && phoneWin(c) === best.fare) : [...quoted].sort((a, b) => (a.report!.militaryFare! - a.webPrice!) - (b.report!.militaryFare! - b.webPrice!))[0];
  const desk = best ? deskOf(best.iata) : null;
  const others = calls.filter((c) => c !== shown);
  const last = calls.map((c) => c.updatedAt || c.createdAt).sort().pop() ?? "";
  const when = last ? new Date(last).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }) : "";
  const n = new Set(calls.map((c) => c.id)).size;
  const name = shown ? airlineName(shown.iata, shown.airline) : "";
  const flight = shown ? results.find((r) => r.iata === shown.iata && sameFlights(r.flights, shown.flight.flights)) ?? results.find((r) => r.iata === shown.iata) : undefined;
  const freeBags = !!perkTags(flight?.perk, trip.status)?.bags;
  const web = shown?.webPrice ?? null;
  const mil = shown?.report?.militaryFare ?? null;
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card" data-testid="travel-report">
      <p className="px-4 pt-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">We called {n} {n === 1 ? "airline" : "airlines"}{when ? ` · ${when}` : ""}</p>
      {shown && web != null && mil != null ? (
        <div className="flex flex-col gap-3 p-4 pt-2 sm:flex-row sm:items-center">
          <div className="grid flex-1 grid-cols-2 gap-2">
            {[
              { k: "web", label: `${name} online`, v: web, win: !best, sub: best ? "Public web fare" : freeBags ? "Cheaper · bags free with your ID" : "Cheaper" },
              { k: "mil", label: `${name} military fare, by phone`, v: mil, win: !!best, sub: best ? `You save ${money(web - mil)}` : "What the airline quoted" },
            ].map((x) => (
              <div key={x.k} className={`rounded-xl px-3 py-2 ${x.win ? "border-2 border-emerald-500 bg-emerald-50 dark:bg-emerald-500/10" : "border border-border bg-muted/40"}`} data-testid={`report-${x.k}`}>
                <p className={`text-[12px] font-semibold ${x.win ? "text-emerald-800 dark:text-emerald-300" : "text-muted-foreground"}`}>{x.label}</p>
                <p className={`text-[26px] font-bold leading-tight tabular-nums ${x.win ? "" : "text-foreground/70"}`}>{money(x.v)}</p>
                <p className={`text-[12px] ${x.win ? "text-emerald-800 dark:text-emerald-300" : "text-muted-foreground"}`}>{x.sub}</p>
              </div>
            ))}
          </div>
          <div className="sm:w-[270px]">
            {best ? (
              <>
                <p className="text-[17px] font-semibold text-balance" style={HEAD}>The military fare is cheaper. Call {name} to book&nbsp;it.</p>
                <p className="mt-0.5 text-[13px] text-muted-foreground text-balance">Ask for "the military fare for personal travel"{shown.flight.flights.length ? ` on ${list(shown.flight.flights)}` : ""}, {ymdNice(trip.depart)}{trip.return ? `, back ${ymdNice(trip.return)}` : ""}.{shown.report?.conditions ? ` ${shown.report.conditions}` : " Have your military ID ready."}</p>
                {desk && <a href={`tel:${desk.tel}`} className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#053877] px-5 py-2.5 text-[14px] font-semibold text-white"><PhoneCall className="h-4 w-4" /> Call {name}: {desk.phone}</a>}
                {desk?.hours && <p className="mt-1 text-center text-[12px] text-muted-foreground">Open {desk.hours}</p>}
              </>
            ) : (
              <>
                <p className="text-[17px] font-semibold text-balance" style={HEAD}>The online fare is cheaper. Book online{freeBags ? " and use your free bags" : ""}.</p>
                {flight?.url && <a href={flight.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#053877] px-5 py-2.5 text-[14px] font-semibold text-white">Book on {airlineSite(shown.iata) ?? "the airline's site"} <ExternalLink className="h-3.5 w-3.5" /></a>}
              </>
            )}
          </div>
        </div>
      ) : (
        <p className="px-4 pb-3 pt-1 text-[17px] font-semibold text-balance" style={HEAD}>No airline quoted a military fare for these flights. Book the online&nbsp;fare.</p>
      )}
      {others.length > 0 && (
        <div className="grid divide-y divide-border border-t border-border text-[13px] sm:grid-cols-2 sm:divide-y-0 [&>*:nth-child(odd)]:sm:border-r [&>*]:border-border">
          {others.map((c, i) => <p key={`${c.id}-${i}`} className="px-4 py-2.5">{callLine(c)}</p>)}
        </div>
      )}
    </div>
  );
}

/** One airline's answer in plain words: "Delta: military fare $441, online $429. The web fare is better." */
export function callLine(c: CallView): React.ReactNode {
  const name = airlineName(c.iata, c.airline);
  const fare = c.report?.militaryFare ?? null;
  const web = c.webPrice != null ? <> Book online at&nbsp;{money(c.webPrice)}.</> : null;
  const win = phoneWin(c);
  return (
    <>
      <b>{name}{(c.flights?.length ?? 0) > 1 && c.flight.flights.length ? ` ${c.flight.flights.join(", ")}` : ""}:</b>{" "}
      {c.status === "failed" ? <>we couldn't get an answer.{web}</>
        : c.report?.available === "no" ? <>no military fare on this flight.{web}</>
        : win != null && c.webPrice != null ? <>military fare {money(win)} vs {money(c.webPrice)} online. <span className="font-semibold">You save {money(c.webPrice - win)}.</span></>
        : fare != null && c.webPrice != null ? <>military fare {money(fare)}, online {money(c.webPrice)}. <span className="font-semibold">The web fare is better.</span></>
        : <>they couldn't say.{web}</>}
    </>
  );
}
