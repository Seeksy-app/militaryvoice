import type { Express, Request, RequestHandler } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { and, desc, eq, gte } from "drizzle-orm";
import { db, storage, schemaIsReady } from "./storage.js";
import { travelCalls, travelSearches, type TravelCallRow } from "../shared/schema.js";
import { airlineByIata, MILITARY_AIRLINES, MILITARY_CALL_DESKS, MILITARY_FARES_VERIFIED, perkFor, type MilitaryPerk, type TravelerStatus } from "../shared/militaryFares.js";

/**
 * Travel (Andrew, 26 Nov 2026: "Yes, build it"). Creators fly a lot (conferences, speaking), so a signed-in creator
 * searches flights here and sees each airline's military perk for their status beside the price. Where an airline only
 * quotes its military fare by phone, "Have us call" saves a request; an assistant (ElevenLabs Agents, over our own
 * Twilio number; Andrew 26 Nov: "Use another provider" than Synthflow) rings that airline,
 * asks for the military fare on the exact flight, hangs up and we write the report: military fare against web price.
 *
 * HARD GATE: no call to any airline is placed until Andrew OKs one test call. Calls go out only while the setting
 * travel:calls is "on" (off by default) and ELEVENLABS_AGENTS_API_KEY, ELEVENLABS_TRAVEL_AGENT_ID and
 * ELEVENLABS_TRAVEL_PHONE_ID are set. While travel:test-number
 * holds a number, every call rings that number instead of the airline (for a rehearsal with someone playing the desk).
 *
 * Flights come from Parallel's Flights API (search only, ~$5 per 1,000 searches, 120 a minute). An identical search
 * within 30 minutes reuses the stored answer; each account gets SEARCHES_A_DAY searches a day (admins unlimited).
 */

const PARALLEL_FLIGHTS = "https://api.parallel.ai/v1/flights/search";
const ELEVEN = "https://api.elevenlabs.io";
export const CACHE_MS = 30 * 60_000;
const SEARCHES_A_DAY = 25;
/** "Have us call" requests a day per account, flights and hotels together. */
export const CALLS_A_DAY = 3;
export const now = () => new Date().toISOString();
export const dayStart = () => `${now().slice(0, 10)}T00:00:00.000Z`;

export const parallelKey = () =>
  ["PARALLEL_API_KEY", "PARALLEL_AI_API_KEY", "PARALLELAI_API_KEY", "PARALLEL_KEY"].map((n) => (process.env[n] || "").trim()).find(Boolean) || "";
// A key of its own with ElevenAgents read + write, so the Alex/TTS key (ELEVENLABS_API_KEY, no Agents permission)
// stays as it is. The agent is the travel caller; the phone id is our Twilio number as imported into ElevenAgents.
// The agent and phone ids aren't secret: POST /api/admin/travel/setup makes the agent and finds the number, and keeps
// both in site settings (travel:agent-id, travel:phone-id); the env vars, if set, win.
const agentsKey = () => (process.env.ELEVENLABS_AGENTS_API_KEY || "").trim();
let ids = { agent: "", phone: "" };
async function loadIds() {
  ids = {
    agent: (process.env.ELEVENLABS_TRAVEL_AGENT_ID || "").trim() || ((await storage.getSetting("travel:agent-id").catch(() => null)) || "").trim(),
    phone: (process.env.ELEVENLABS_TRAVEL_PHONE_ID || "").trim() || ((await storage.getSetting("travel:phone-id").catch(() => null)) || "").trim(),
  };
  return ids;
}
const travelAgent = () => ids.agent;
const travelPhone = () => ids.phone;
const agentsReady = () => !!agentsKey() && !!travelAgent() && !!travelPhone();

export async function callsOn(): Promise<boolean> {
  return (await storage.getSetting("travel:calls").catch(() => null)) === "on";
}
async function testNumber(): Promise<string> {
  const n = ((await storage.getSetting("travel:test-number").catch(() => null)) || "").replace(/[^\d+]/g, "");
  return /^\+\d{10,15}$/.test(n) ? n : "";
}
/** Whether "Have us call" places a call now, or only saves the request. */
export async function callsLive(): Promise<boolean> {
  await loadIds();
  return (await callsOn()) && agentsReady();
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const emailOf = (req: Request) => String((req as unknown as { hostEmail?: string }).hostEmail ?? "").trim().toLowerCase();

// ---- Flight search ------------------------------------------------------------------------------------------------

type Segment = { airline?: string; flight_number?: string; departure_airport?: string; departure_time?: string; arrival_airport?: string; arrival_time?: string; duration_minutes?: number; aircraft?: string; cabin?: string; overnight?: boolean };
export type FlightLeg = { departure_airport: string; departure_time: string; arrival_airport: string; arrival_time: string; duration_minutes: number; stops: number; segments: Segment[]; layovers: { airport: string; duration_minutes: number; overnight?: boolean }[] };
type ParallelResult = { url?: string; price?: number; outbound?: FlightLeg; inbound?: FlightLeg };

export type TravelQuery = { from: string; to: string; depart: string; return: string; status: TravelerStatus };
export type TravelResult = {
  /** Index in this search; "Have us call" sends it back with the searchId. */
  i: number;
  /** Total in USD for one adult (the round-trip total for a round trip), or null when none is listed. */
  price: number | null;
  url: string;
  /** The airline flying the first segment: its code, as in flight numbers. */
  iata: string;
  airline: string;
  flights: string[];
  outbound: FlightLeg;
  inbound: FlightLeg | null;
  perk: MilitaryPerk | null;
  /** Active duty, and this airline quotes its military fare only by phone: show "Have us call". */
  canCall: boolean;
};
export type TravelSearchResponse = {
  searchId: number;
  cached: boolean;
  searchesLeft: number | null;
  query: TravelQuery;
  results: TravelResult[];
  /** The perk of every airline in the results, for this status, plus the WeSalute-only airlines worth knowing. */
  perks: MilitaryPerk[];
  notes: string[];
  verified: string;
  /** false: "Have us call" saves the request and we call later; true: it calls now. */
  callsLive: boolean;
};

const IATA = /^[A-Z]{3}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/**
 * One airport ("DCA") or a metro of up to three ("DCA,IAD,BWI", UI/UX 26 Nov: "Washington, DC (all airports)").
 * Returns the codes deduped and sorted, so "IAD,DCA" and "DCA,IAD" share a cache key; null if any code is bad.
 */
const codesOf = (s: string): string[] | null => {
  const codes = s.split(",").map((c) => c.trim()).filter((c, i, all) => c && all.indexOf(c) === i).sort();
  return codes.length >= 1 && codes.length <= 3 && codes.every((c) => IATA.test(c)) ? codes : null;
};
/** The airports of one side of a query, as a list. */
export const airportsOf = (side: string) => side.split(",");
function readQuery(body: unknown): TravelQuery {
  const b = (body ?? {}) as Record<string, unknown>;
  const fromCodes = codesOf(String(b.from ?? "").toUpperCase());
  const toCodes = codesOf(String(b.to ?? "").toUpperCase());
  const depart = String(b.depart ?? "").trim();
  const ret = String(b.return ?? "").trim();
  const status: TravelerStatus = b.status === "active" ? "active" : "veteran";
  if (!fromCodes || !toCodes) throw new HttpError(400, "Use the three-letter airport codes, like DCA or SAN.");
  if (fromCodes.some((c) => toCodes.includes(c))) throw new HttpError(400, "Pick two different airports.");
  const from = fromCodes.join(",");
  const to = toCodes.join(",");
  const today = now().slice(0, 10);
  if (!DAY.test(depart) || depart < today) throw new HttpError(400, "Pick a departure date from today on.");
  if (ret && (!DAY.test(ret) || ret < depart)) throw new HttpError(400, "The return date has to be on or after the departure date.");
  return { from, to, depart, return: ret, status };
}
const keyOf = (q: TravelQuery) => `${q.from}-${q.to}-${q.depart}-${q.return || "oneway"}`;
const carrierOf = (leg?: FlightLeg) => String(leg?.segments?.[0]?.flight_number ?? "").trim().slice(0, 2).toUpperCase();

async function searchParallel(q: TravelQuery): Promise<ParallelResult[]> {
  if (!parallelKey()) throw new HttpError(503, "Flight search isn't switched on yet.");
  const r = await fetch(PARALLEL_FLIGHTS, {
    method: "POST",
    headers: { "x-api-key": parallelKey(), "Content-Type": "application/json" },
    body: JSON.stringify({ origins: airportsOf(q.from), destinations: airportsOf(q.to), departure_date: q.depart, ...(q.return ? { return_date: q.return } : {}), advanced_settings: { max_results: 20 } }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!r.ok) {
    const text = (await r.text()).slice(0, 400);
    console.error("Parallel flights:", r.status, text);
    if (r.status === 422 || r.status === 400) throw new HttpError(400, "We couldn't search that trip. Check the airports and dates.");
    if (r.status === 429) throw new HttpError(429, "Lots of people are searching right now. Try again in a minute.");
    throw new HttpError(502, "Flight search didn't answer. Try again in a minute.");
  }
  const j = (await r.json()) as { results?: ParallelResult[] };
  return Array.isArray(j.results) ? j.results : [];
}

export function shape(raw: ParallelResult[], q: TravelQuery): TravelResult[] {
  const out: TravelResult[] = [];
  raw.forEach((r, i) => {
    if (!r?.outbound?.segments?.length) return;
    const iata = carrierOf(r.outbound);
    if (iata === "NK") return; // Spirit stopped flying on 2 May 2026
    const a = airlineByIata(iata);
    const perk = a ? perkFor(a, q.status) : null;
    out.push({
      i,
      price: typeof r.price === "number" ? r.price : null,
      url: String(r.url ?? ""),
      iata,
      airline: a?.airline || String(r.outbound.segments[0].airline ?? iata),
      flights: [...r.outbound.segments, ...(r.inbound?.segments ?? [])].map((s) => String(s.flight_number ?? "")).filter(Boolean),
      outbound: r.outbound,
      inbound: r.inbound ?? null,
      perk,
      // phoneOnly is also true for veterans on JetBlue (WeSalute+ books by phone or chat), but that's a fixed 5%,
      // so there's nothing for us to ask: "Have us call" stays active duty only.
      canCall: q.status === "active" && !!perk?.phoneOnly,
    });
  });
  return out;
}

function perksAndNotes(results: TravelResult[], status: TravelerStatus) {
  const seen = new Set(results.map((r) => r.iata));
  // The WeSalute airlines (Breeze, Avelo) rarely show up in a search but can be the best deal for veterans.
  for (const extra of ["MX", "XP"]) seen.add(extra);
  const perks = MILITARY_AIRLINES.filter((a) => a.iata && seen.has(a.iata) && a.quick.status === "operating").map((a) => perkFor(a, status));
  const notes = [
    "Prices are the airlines' public web fares. Military fares and perks change, so check with the airline before you book.",
    "The Defense Travel System (DTS) is for official travel only. Book personal and speaking trips with the airline.",
    "Spirit stopped flying on 2 May 2026.",
  ];
  if (status === "veteran") notes.unshift("Most airlines have no veteran fare. WeSalute (free or WeSalute+) unlocks the veteran discounts on Breeze, Avelo, JetBlue, Alaska and Hawaiian.");
  return { perks, notes };
}

async function searchesToday(email: string): Promise<number> {
  const rows = await db.select({ id: travelSearches.id }).from(travelSearches).where(and(eq(travelSearches.ownerEmail, email), eq(travelSearches.kind, "flight"), gte(travelSearches.createdAt, dayStart())));
  return rows.length;
}

async function search(email: string, q: TravelQuery, admin: boolean): Promise<TravelSearchResponse> {
  const used = await searchesToday(email);
  if (!admin && used >= SEARCHES_A_DAY) throw new HttpError(429, `You've run today's ${SEARCHES_A_DAY} flight searches. They come back tomorrow.`);
  const key = keyOf(q);
  const since = new Date(Date.now() - CACHE_MS).toISOString();
  const [hit] = await db.select().from(travelSearches)
    .where(and(eq(travelSearches.key, key), eq(travelSearches.kind, "flight"), eq(travelSearches.error, ""), gte(travelSearches.createdAt, since)))
    .orderBy(desc(travelSearches.createdAt)).limit(1);
  let raw: ParallelResult[];
  let cached = false;
  if (hit?.results) {
    raw = JSON.parse(hit.results) as ParallelResult[];
    cached = true;
  } else {
    try {
      raw = await searchParallel(q);
    } catch (err) {
      await db.insert(travelSearches).values({ ownerEmail: email, key, query: JSON.stringify(q), error: (err as Error).message.slice(0, 300), createdAt: now() });
      throw err;
    }
  }
  const [row] = await db.insert(travelSearches).values({ ownerEmail: email, key, query: JSON.stringify(q), results: JSON.stringify(raw), cached, createdAt: now() }).returning();
  const results = shape(raw, q);
  return {
    searchId: row.id,
    cached,
    searchesLeft: admin ? null : Math.max(0, SEARCHES_A_DAY - used - 1),
    query: q,
    results,
    ...perksAndNotes(results, q.status),
    verified: MILITARY_FARES_VERIFIED,
    callsLive: await callsLive(),
  };
}

// ---- The example search on the empty page (Andrew via PM, 29 Nov: "Yes, real example") -----------------------------
// One real Parallel search a day, Washington (all airports) to San Francisco, round trip, 14 and 20 days out, run from
// the 5-minute outbox sweep and kept as the page's example until the next one lands. It's ours, not a creator's: the
// rows have their own kind, so nobody's 25 a day counts it and nobody's 30-minute cache reuses it. At most
// EXAMPLE_TRIES attempts a day; if today's all fail, yesterday's stays. Never a made-up fare: nothing stored, no results.
const EXAMPLE_KIND = "flight-example";
const EXAMPLE_OWNER = "system:travel-example";
const EXAMPLE_TRIES = 3;
const EXAMPLE_ROUTE = { from: "BWI,DCA,IAD", to: "SFO" };
/** Today's date in Eastern time, plus n days (YYYY-MM-DD). */
function etDay(n = 0): string {
  const d = new Date(Date.now() + n * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** The outbox sweep calls this every 5 minutes; it searches only when today's example isn't in yet. */
export async function travelExampleTick(): Promise<string> {
  if (!parallelKey()) return "no key";
  if ((await storage.getSetting("travel:example").catch(() => null)) === "off") return "off";
  await schemaIsReady();
  const today = etDay();
  const rows = await db.select({ error: travelSearches.error, createdAt: travelSearches.createdAt, query: travelSearches.query }).from(travelSearches)
    .where(and(eq(travelSearches.kind, EXAMPLE_KIND), gte(travelSearches.createdAt, new Date(Date.now() - 36 * 3_600_000).toISOString())));
  const todays = rows.filter((r) => { try { return (JSON.parse(r.query) as { day?: string }).day === today; } catch { return false; } });
  if (todays.some((r) => !r.error)) return "done";
  if (todays.length >= EXAMPLE_TRIES) return "gave up today";
  const q: TravelQuery = { ...EXAMPLE_ROUTE, depart: etDay(14), return: etDay(20), status: "veteran" };
  const key = `example:${keyOf(q)}`;
  const query = JSON.stringify({ ...q, day: today });
  try {
    const raw = await searchParallel(q);
    // An empty answer isn't an example: count it as a try and keep yesterday's.
    if (!shape(raw, q).length) throw new Error("no flights came back");
    await db.insert(travelSearches).values({ ownerEmail: EXAMPLE_OWNER, kind: EXAMPLE_KIND, key, query, results: JSON.stringify(raw), createdAt: now() });
    console.log(`Travel example search: ${shape(raw, q).length} flights for ${q.from} to ${q.to}, ${q.depart} to ${q.return}.`);
    return "searched";
  } catch (err) {
    await db.insert(travelSearches).values({ ownerEmail: EXAMPLE_OWNER, kind: EXAMPLE_KIND, key, query, error: (err as Error).message.slice(0, 300), createdAt: now() });
    console.warn("Travel example search:", (err as Error).message);
    return "failed";
  }
}

export type TravelExample = { from: string; to: string; depart: string; return: string; checkedAt: string | null; results: TravelResult[] };
/** The newest example that worked, shaped for this viewer's status; results [] when there's none. */
async function travelExample(status: TravelerStatus): Promise<TravelExample> {
  const [row] = await db.select().from(travelSearches)
    .where(and(eq(travelSearches.kind, EXAMPLE_KIND), eq(travelSearches.error, "")))
    .orderBy(desc(travelSearches.createdAt)).limit(1);
  if (!row?.results) return { ...EXAMPLE_ROUTE, depart: "", return: "", checkedAt: null, results: [] };
  const q = { ...(JSON.parse(row.query) as TravelQuery), status };
  let raw: ParallelResult[] = [];
  try { raw = JSON.parse(row.results) as ParallelResult[]; } catch { raw = []; }
  // "Have us call" needs a search of their own, so it's off on the example.
  const results = shape(raw, q).map((r) => ({ ...r, canCall: false }));
  return { from: q.from, to: q.to, depart: q.depart, return: q.return, checkedAt: results.length ? row.createdAt : null, results };
}

// ---- "Have us call" -----------------------------------------------------------------------------------------------

type CallFlight = { from: string; to: string; depart: string; return: string; flights: string[]; outbound: FlightLeg; inbound: FlightLeg | null; cabin: string };
export type TravelCallReport = {
  /** yes: they quoted a military fare; no: there isn't one on this flight; unknown: we couldn't find out. */
  available: "yes" | "no" | "unknown";
  militaryFare: number | null;
  /** militaryFare minus the web price (negative = cheaper), when both are known. */
  difference: number | null;
  conditions: string;
  summary: string;
  /** One per flight they picked on this airline, in their order (Andrew 29 Nov: top two or three). */
  flights?: TravelFlightReport[];
};
/** What the airline said about one picked flight: the military fare it quoted, or that it couldn't quote one. */
export type TravelFlightReport = {
  /** Their ranking across everything they picked (1 = first choice). */
  rank: number;
  available: "yes" | "no" | "unknown";
  militaryFare: number | null;
  difference: number | null;
  conditions: string;
  summary: string;
};
/** One flight they picked, as stored on its airline's call. */
type CallPick = { rank: number; flight: CallFlight; webPriceCents: number };
export const PICKS_MAX = 3;
export type TravelCallView = {
  id: number;
  iata: string;
  airline: string;
  traveler: TravelerStatus;
  flight: CallFlight;
  webPrice: number | null;
  /** waiting: saved, the call hasn't gone out yet; calling; done; failed. */
  status: "waiting" | "calling" | "done" | "failed";
  report: TravelCallReport | null;
  /** Every flight asked about on this call, in their order, each with its own answer once the call is done. */
  flights: { rank: number; flight: CallFlight; webPrice: number | null; report: TravelFlightReport | null }[];
  error: string;
  createdAt: string;
  updatedAt: string;
};

/** The flights on a call: its picks, or (calls from before 29 Nov) the one flight. */
function picksOf(c: TravelCallRow): CallPick[] {
  try {
    const p = c.picks ? (JSON.parse(c.picks) as CallPick[]) : [];
    if (Array.isArray(p) && p.length) return p;
  } catch { /* fall through */ }
  return [{ rank: 1, flight: JSON.parse(c.flight) as CallFlight, webPriceCents: c.webPriceCents }];
}

function viewOf(c: TravelCallRow): TravelCallView {
  let report: TravelCallReport | null = null;
  try { report = c.report ? (JSON.parse(c.report) as TravelCallReport) : null; } catch { report = null; }
  const picks = picksOf(c);
  const forPick = (p: CallPick, n: number): TravelFlightReport | null => {
    if (!report) return null;
    const hit = report.flights?.find((f) => f.rank === p.rank);
    if (hit) return hit;
    // A one-flight report (before 29 Nov) is that flight's answer.
    return n === 0 && picks.length === 1 ? { rank: p.rank, available: report.available, militaryFare: report.militaryFare, difference: report.difference, conditions: report.conditions, summary: report.summary } : null;
  };
  return {
    id: c.id,
    iata: c.iata,
    airline: airlineByIata(c.iata)?.airline || c.iata,
    traveler: c.traveler === "veteran" ? "veteran" : "active",
    flight: JSON.parse(c.flight) as CallFlight,
    webPrice: c.webPriceCents ? c.webPriceCents / 100 : null,
    status: (["waiting", "calling", "done", "failed"].includes(c.status) ? c.status : "waiting") as TravelCallView["status"],
    report,
    flights: picks.map((p, n) => ({ rank: p.rank, flight: p.flight, webPrice: p.webPriceCents ? p.webPriceCents / 100 : null, report: forPick(p, n) })),
    error: c.error,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

const spoken = (leg: FlightLeg) => leg.segments.map((s) => `${s.flight_number} from ${s.departure_airport} at ${String(s.departure_time ?? "").slice(11)} to ${s.arrival_airport}`).join(", then ");
const spokenDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** What the assistant says and does. Everything personal stays off the call. */
const tripOf = (f: CallFlight) => `${spokenDate(f.depart)}: ${spoken(f.outbound)}${f.inbound && f.return ? `; returning ${spokenDate(f.return)}: ${spoken(f.inbound)}` : ""}`;
/** Two or three flights on one airline: one call asks about each, in the traveler's order. */
function picksPrompt(airline: string, picks: CallPick[]) {
  const options = picks.map((p, n) => `Option ${n + 1}, one adult, ${p.flight.cabin || "economy"}: ${tripOf(p.flight)}.${p.webPriceCents ? ` The public web price is $${(p.webPriceCents / 100).toFixed(2)} total.` : ""}`).join("\n");
  const one = callPrompt(airline, picks[0].flight, null);
  const swaps: [RegExp | string, string][] = [
    [/Your one job is to learn whether [\s\S]+? costs\./, `Your one job is to learn whether ${airline} has a military fare on each of ${picks.length} exact itineraries the traveler picked, and what each costs.`],
    [/The itinerary, one adult, [\s\S]+?\n\nHow to run the call:/, `The itineraries, in the traveler's order of preference:\n${options}\n\nHow to run the call:`],
    ["- Ask: is there a military fare for personal travel on exactly these flights, and what is the total price? Read the flight numbers, dates and airports slowly.", "- Take the options one at a time, in order. For each, ask: is there a military fare for personal travel on exactly these flights, and what is the total price? Read the flight numbers, dates and airports slowly, and say which option you're on."],
    ["- If there is one, ask what", "- For each option that has one, ask what"],
    ["- If there isn't one, ask once whether any other military discount applies, then thank them.", "- If an option has none, say so and move to the next. After the last option, ask once whether any other military discount applies."],
    ["- Discuss anything other than this fare.", "- Discuss anything other than these fares."],
  ];
  let prompt = one.prompt;
  for (const [from, to] of swaps) {
    const next = prompt.replace(from, to);
    if (next === prompt) throw new Error(`picksPrompt: a line didn't change (${String(from).slice(0, 40)})`);
    prompt = next;
  }
  return { greeting: one.greeting, prompt };
}
function callPrompt(airline: string, f: CallFlight, webPrice: number | null) {
  const trip = tripOf(f);
  const greeting = `Hi, I'm an automated assistant calling on behalf of a traveler who's an active-duty U.S. service member. I'm not booking today, just asking about a fare. Is this the right place to ask about military fares?`;
  const prompt = `You are an automated phone assistant for MilitaryVoices.io. You are calling ${airline} reservations on behalf of one traveler, an active-duty U.S. service member traveling for personal reasons (a conference or speaking trip, not on orders). Your one job is to learn whether ${airline} has a military fare on one exact itinerary, and what it costs.

The itinerary, one adult, ${f.cabin || "economy"}: ${trip}.${webPrice ? ` The public web price is $${webPrice.toFixed(2)} total.` : ""}

How to run the call:
- If you reach a phone menu, choose the options for reservations, a new booking or a live agent. Wait on hold if you have to.
- When a person answers, say you're an automated assistant calling for a traveler who is an active-duty service member, and that you're asking about a fare, not booking.
- Ask: is there a military fare for personal travel on exactly these flights, and what is the total price? Read the flight numbers, dates and airports slowly.
- If there is one, ask what the traveler needs to qualify and show (for example a military ID at check-in), and whether it has different change rules or bags. Repeat the price back to confirm it.
- If there isn't one, ask once whether any other military discount applies, then thank them.
- Then say thank you and goodbye, and end the call. Keep it short and polite.

Never, under any circumstances:
- Give, invent or confirm any name, date of birth, phone number, email, address, card number, military or DoD ID number, frequent-flyer number or any other personal detail. If they need any of these to quote a fare, say the traveler will call back themselves, thank them and end the call.
- Book, hold, pay for, cancel or change anything, or accept any terms.
- Pretend to be a human or to be the traveler. If asked, say you're an automated assistant.
- Discuss anything other than this fare.`;
  return { greeting, prompt };
}

/**
 * Other things "Have us call" can ring (hotels, server/creatorHotels.ts). Each kind says who to ring and what to say,
 * and writes its own report from the transcript; the gate, the claim on the row, the call itself and the read-back
 * are shared here.
 */
export type CallKind = {
  plan(c: TravelCallRow): { to: string; greeting: string; prompt: string; vars: Record<string, string> } | { error: string };
  report(c: TravelCallRow, transcript: string): Promise<unknown>;
  view(c: TravelCallRow): unknown;
};
const callKinds: Record<string, CallKind> = {};
export function registerCallKind(kind: string, k: CallKind) { callKinds[kind] = k; }
const viewAny = (c: TravelCallRow) => (c.kind && c.kind !== "flight" && callKinds[c.kind] ? callKinds[c.kind].view(c) : viewOf(c));

async function eleven(path: string, init?: RequestInit) {
  return fetch(`${ELEVEN}${path}`, { ...init, headers: { "xi-api-key": agentsKey(), "Content-Type": "application/json", ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(30_000) });
}

/** Rings the airline (or the test number). Refuses unless calls are switched on: the hard gate. */
export async function placeCall(id: number): Promise<TravelCallRow> {
  if (!(await callsOn())) throw new HttpError(409, "Calls are switched off (travel:calls isn't \"on\").");
  await loadIds();
  if (!agentsReady()) throw new HttpError(503, "ElevenAgents isn't set up: ELEVENLABS_AGENTS_API_KEY, or the travel agent or phone number (POST /api/admin/travel/setup).");
  // Claim the row so two requests can't ring twice.
  const [c] = await db.update(travelCalls).set({ status: "calling", updatedAt: now() }).where(and(eq(travelCalls.id, id), eq(travelCalls.status, "waiting"))).returning();
  if (!c) throw new HttpError(409, "That call isn't waiting.");
  const fail = async (why: string) => {
    const [row] = await db.update(travelCalls).set({ status: "failed", error: why.slice(0, 300), updatedAt: now() }).where(eq(travelCalls.id, c.id)).returning();
    return row;
  };
  let plan: { to: string; greeting: string; prompt: string; vars: Record<string, string> };
  if (c.kind && c.kind !== "flight") {
    const k = callKinds[c.kind];
    if (!k) return fail(`No caller for "${c.kind}".`);
    const p = k.plan(c);
    if ("error" in p) return fail(p.error);
    plan = p;
  } else {
    const picks = picksOf(c);
    const airline = airlineByIata(c.iata)?.airline || c.iata;
    let words: { greeting: string; prompt: string };
    try { words = picks.length > 1 ? picksPrompt(airline, picks) : callPrompt(airline, picks[0].flight, c.webPriceCents ? c.webPriceCents / 100 : null); } catch (err) { return fail((err as Error).message); }
    plan = { to: MILITARY_CALL_DESKS[c.iata]?.phone || "", ...words, vars: { airline, flights: picks.flatMap((p) => p.flight.flights).join(", ") } };
  }
  // While a test number is set, every call rings it instead.
  const to = (await testNumber()) || plan.to;
  if (!to) return fail("No number to call.");
  const { greeting, prompt } = plan;
  try {
    // ElevenAgents outbound call over our imported Twilio number. The per-call prompt and first message are
    // conversation overrides, which the agent must allow (Security tab: System prompt, First message).
    const r = await eleven("/v1/convai/twilio/outbound-call", {
      method: "POST",
      body: JSON.stringify({
        agent_id: travelAgent(),
        agent_phone_number_id: travelPhone(),
        to_number: to,
        conversation_initiation_client_data: {
          conversation_config_override: { agent: { first_message: greeting, prompt: { prompt } } },
          dynamic_variables: { ...plan.vars, travel_call_id: String(c.id) },
        },
      }),
    });
    const j = (await r.json().catch(() => ({}))) as { success?: boolean; message?: string; conversation_id?: string; detail?: unknown };
    const callId = String(j.conversation_id ?? "");
    if (!r.ok || !j.success || !callId) {
      const why = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail ?? j.message ?? "");
      return fail(`ElevenLabs didn't start the call (${r.status} ${why.slice(0, 200)}).`);
    }
    const [row] = await db.update(travelCalls).set({ callId, calledNumber: to, updatedAt: now() }).where(eq(travelCalls.id, c.id)).returning();
    return row;
  } catch (err) {
    return fail(`Couldn't reach ElevenLabs: ${(err as Error).message}`);
  }
}

type ElevenConversation = {
  status?: "initiated" | "in-progress" | "processing" | "done" | "failed";
  transcript?: { role?: "user" | "agent"; message?: string | null; time_in_call_secs?: number }[];
  metadata?: { call_duration_secs?: number; termination_reason?: string; cost_fiat?: number };
};

/** A call that's ringing or ended: read it from ElevenLabs and, once it's over, write the report. */
export async function refresh(c: TravelCallRow): Promise<TravelCallRow> {
  if (c.status !== "calling" || !c.callId || !agentsKey()) return c;
  const r = await eleven(`/v1/convai/conversations/${encodeURIComponent(c.callId)}`).catch(() => null);
  if (!r?.ok) return c;
  const call = (await r.json().catch(() => ({}))) as ElevenConversation;
  const status = String(call.status ?? "");
  if (status !== "done" && status !== "failed") return c;
  // "user" is whoever picked up: the airline's or hotel's agent (or its phone menu).
  const turns = (call.transcript ?? []).filter((t) => (t.message ?? "").trim());
  const them = c.kind === "hotel" ? "hotel" : "airline";
  const transcript = turns.map((t) => `${t.role === "agent" ? "assistant" : them}: ${String(t.message).trim()}`).join("\n");
  const durationSec = Math.round(Number(call.metadata?.call_duration_secs) || 0);
  const airlineSpoke = turns.some((t) => t.role === "user");
  if (status !== "done" || !airlineSpoke || transcript.trim().length < 40) {
    const reason = String(call.metadata?.termination_reason ?? "").trim();
    const why = status === "done" ? "The call ended before anyone answered the question." : `The call didn't go through${reason ? ` (${reason.slice(0, 120)})` : ""}.`;
    const [row] = await db.update(travelCalls).set({ status: "failed", transcript, durationSec, error: why, updatedAt: now() }).where(eq(travelCalls.id, c.id)).returning();
    return row;
  }
  const report = await (c.kind && c.kind !== "flight" ? callKinds[c.kind]?.report(c, transcript) ?? Promise.reject(new Error(`no ${c.kind} writer`)) : writeReport(c, transcript)).catch((err) => {
    console.error("Travel report:", (err as Error).message);
    return null;
  });
  const [row] = await db.update(travelCalls).set({
    status: report ? "done" : "failed",
    report: report ? JSON.stringify(report) : "",
    error: report ? "" : "We made the call but couldn't write up the answer.",
    transcript,
    durationSec,
    updatedAt: now(),
  }).where(eq(travelCalls.id, c.id)).returning();
  return row;
}

/** Two or three flights on one call: an answer per flight, each only from what the airline said. */
async function writePicksReport(c: TravelCallRow, picks: CallPick[], transcript: string): Promise<TravelCallReport> {
  const list = picks.map((p, n) => `Option ${n + 1}: ${p.flight.flights.join(", ")} on ${p.flight.depart}${p.flight.return ? `, returning ${p.flight.return}` : ""}${p.webPriceCents ? ` (public web price $${(p.webPriceCents / 100).toFixed(2)})` : ""}`).join("\n");
  const client = new Anthropic();
  const out = await client.messages.create({
    model: "claude-sonnet-5",
    max_tokens: 1200,
    system: `You read the transcript of a phone call in which an automated assistant asked an airline whether a military fare exists on each of several itineraries and what each costs. The itineraries, in order:\n${list}\nAnswer ONLY from what the airline's agent said in the transcript; never guess, and never carry a price from one option to another. Reply with one JSON object and nothing else: {"flights": [{"option": number, "available": "yes" | "no" | "unknown", "militaryFare": number or null (the total the agent quoted for that option's military fare, in US dollars), "conditions": string (as the agent said them; empty if none), "summary": string (one plain sentence for the traveler about that option, e.g. "They quoted a military fare of $412 on option 1, $38 less than the web price." or "They couldn't quote a military fare on option 2.")}], "summary": string (one or two plain sentences across all the options)}. Give one entry per option, in order; an option the call never reached is "unknown".`,
    messages: [{ role: "user", content: `Transcript:\n\n${transcript.slice(0, 30_000)}` }],
  });
  const text = out.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("").trim();
  const j = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as { flights?: { option?: number; available?: string; militaryFare?: unknown; conditions?: unknown; summary?: unknown }[]; summary?: unknown };
  const flights: TravelFlightReport[] = picks.map((p, n) => {
    const f = (j.flights ?? []).find((x) => Number(x.option) === n + 1);
    const available = f?.available === "yes" || f?.available === "no" ? f.available : "unknown";
    const militaryFare = typeof f?.militaryFare === "number" && f.militaryFare > 0 ? Math.round(f.militaryFare * 100) / 100 : null;
    const web = p.webPriceCents ? p.webPriceCents / 100 : null;
    return {
      rank: p.rank,
      available,
      militaryFare,
      difference: militaryFare !== null && web !== null ? Math.round((militaryFare - web) * 100) / 100 : null,
      conditions: String(f?.conditions ?? "").slice(0, 600),
      summary: String(f?.summary ?? "").slice(0, 300) || "They couldn't quote a military fare on this one.",
    };
  });
  const first = flights[0];
  return { available: first.available, militaryFare: first.militaryFare, difference: first.difference, conditions: first.conditions, summary: String(j.summary ?? "").slice(0, 400) || first.summary, flights };
}

async function writeReport(c: TravelCallRow, transcript: string): Promise<TravelCallReport> {
  const picks = picksOf(c);
  if (picks.length > 1) return writePicksReport(c, picks, transcript);
  const web = c.webPriceCents ? c.webPriceCents / 100 : null;
  const client = new Anthropic();
  const out = await client.messages.create({
    model: "claude-sonnet-5",
    max_tokens: 600,
    system: `You read the transcript of a phone call in which an automated assistant asked an airline whether a military fare exists on one itinerary and what it costs. Answer ONLY from what the airline's agent said in the transcript; never guess. Reply with one JSON object and nothing else: {"available": "yes" | "no" | "unknown", "militaryFare": number or null (the total price the agent quoted for the military fare, in US dollars), "conditions": string (who qualifies, what to show, change rules or bags, as the agent said them; empty if none), "summary": string (one or two plain sentences for the traveler, e.g. "Delta quoted a military fare of $412, $38 less than the web price. Bring your military ID to check-in.")}.${web ? ` The public web price was $${web.toFixed(2)}.` : ""}`,
    messages: [{ role: "user", content: `Transcript:\n\n${transcript.slice(0, 30_000)}` }],
  });
  const text = out.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("").trim();
  const j = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Partial<TravelCallReport>;
  const available = j.available === "yes" || j.available === "no" ? j.available : "unknown";
  const militaryFare = typeof j.militaryFare === "number" && j.militaryFare > 0 ? Math.round(j.militaryFare * 100) / 100 : null;
  return {
    available,
    militaryFare,
    difference: militaryFare !== null && web !== null ? Math.round((militaryFare - web) * 100) / 100 : null,
    conditions: String(j.conditions ?? "").slice(0, 600),
    summary: String(j.summary ?? "").slice(0, 400),
  };
}

/** One result of one of their own searches, checked for "Have us call". */
async function pickOf(email: string, searchId: number, i: number, searches: Map<number, { q: TravelQuery; raw: ParallelResult[] } | null>) {
  if (!searches.has(searchId)) {
    const [s] = await db.select().from(travelSearches).where(and(eq(travelSearches.id, searchId), eq(travelSearches.ownerEmail, email), eq(travelSearches.kind, "flight"))).limit(1);
    let raw: ParallelResult[] = [];
    try { raw = s?.results ? (JSON.parse(s.results) as ParallelResult[]) : []; } catch { raw = []; }
    searches.set(searchId, s?.results ? { q: JSON.parse(s.query) as TravelQuery, raw } : null);
  }
  const got = searches.get(searchId);
  if (!got) throw new HttpError(404, "Search again, then pick the flight.");
  const raw = got.raw[i];
  const res = raw ? shape([raw], got.q)[0] : undefined;
  if (!res) throw new HttpError(404, "Search again, then pick the flight.");
  if (!res.canCall) throw new HttpError(400, got.q.status === "active" ? `${res.airline} doesn't quote military fares by phone. Book it online.` : "Phone-only military fares are for active duty.");
  const q = got.q;
  // The airports this flight really uses (a metro search has several on each side).
  const flight: CallFlight = { from: res.outbound.departure_airport || airportsOf(q.from)[0], to: res.outbound.arrival_airport || airportsOf(q.to)[0], depart: q.depart, return: q.return, flights: res.flights, outbound: res.outbound, inbound: res.inbound, cabin: String(res.outbound.segments[0]?.cabin ?? "Economy") };
  return { res, q, flight };
}

/**
 * "Have us call" on their top picks (Andrew 29 Nov: "Please pick your top two flights or top three flights, and then
 * we'll call. It can be the same airline or different airlines, but we'll only call up to three"). 1 to PICKS_MAX
 * results of their own searches, in their order. One call per airline asks about every pick on it, in that order, so
 * three flights on two airlines is two calls. The shared CALLS_A_DAY counts calls, not flights.
 */
async function requestCalls(email: string, refs: { searchId: number; i: number }[]): Promise<TravelCallView[]> {
  if (!refs.length) throw new HttpError(400, "Pick a flight first.");
  if (refs.length > PICKS_MAX) throw new HttpError(400, `Pick up to ${PICKS_MAX} flights.`);
  if (new Set(refs.map((r) => `${r.searchId}:${r.i}`)).size !== refs.length) throw new HttpError(400, "Pick each flight once.");
  const searches = new Map<number, { q: TravelQuery; raw: ParallelResult[] } | null>();
  const picked = [];
  for (const r of refs) picked.push(await pickOf(email, r.searchId, r.i, searches));
  // Group by airline, keeping their order: the airline of their first pick is the first call.
  const groups = new Map<string, { searchId: number; traveler: TravelerStatus; picks: CallPick[] }>();
  picked.forEach((p, n) => {
    const g = groups.get(p.res.iata) ?? groups.set(p.res.iata, { searchId: refs[n].searchId, traveler: p.q.status, picks: [] }).get(p.res.iata)!;
    g.picks.push({ rank: n + 1, flight: p.flight, webPriceCents: p.res.price ? Math.round(p.res.price * 100) : 0 });
  });
  const calls = await db.select({ id: travelCalls.id }).from(travelCalls).where(and(eq(travelCalls.ownerEmail, email), gte(travelCalls.createdAt, dayStart())));
  const left = Math.max(0, CALLS_A_DAY - calls.length);
  if (!left) throw new HttpError(429, `You've asked for today's ${CALLS_A_DAY} calls. Ask again tomorrow.`);
  if (groups.size > left) throw new HttpError(429, `Those flights need ${groups.size} calls (one per airline), and you have ${left} left today. Pick flights on fewer airlines, or ask again tomorrow.`);
  const live = await callsLive();
  const out: TravelCallView[] = [];
  for (const [iata, g] of Array.from(groups)) {
    let [row] = await db.insert(travelCalls).values({
      ownerEmail: email,
      searchId: g.searchId,
      iata,
      traveler: g.traveler,
      flight: JSON.stringify(g.picks[0].flight),
      webPriceCents: g.picks[0].webPriceCents,
      // Always kept, so a lone pick keeps its rank (their 2nd choice on its own airline is still "2").
      picks: JSON.stringify(g.picks),
      createdAt: now(),
      updatedAt: now(),
    }).returning();
    if (live) row = await placeCall(row.id).catch(() => row);
    out.push(viewOf(row));
  }
  return out;
}

async function requestCall(email: string, searchId: number, i: number): Promise<TravelCallView> {
  return (await requestCalls(email, [{ searchId, i }]))[0];
}

// ---- Routes -------------------------------------------------------------------------------------------------------

export function registerCreatorTravel(app: Express, requireHostSession: RequestHandler, requireAdmin: RequestHandler) {
  const send = (res: import("express").Response, err: unknown) => {
    if (err instanceof HttpError) return void res.status(err.status).json({ message: err.message });
    console.error("Travel:", (err as Error)?.message);
    res.status(500).json({ message: "Something went wrong. Try again in a minute." });
  };

  /** Signed in: search flights; each result carries the airline's perk for the traveler's status. */
  app.post("/api/travel/search", requireHostSession, async (req, res) => {
    try {
      await schemaIsReady();
      const email = emailOf(req);
      res.json(await search(email, readQuery(req.body), await storage.isAdminEmail(email)));
    } catch (err) { send(res, err); }
  });

  /** The airline perks on their own (the page can show them before any search). */
  app.get("/api/travel/perks", requireHostSession, async (req, res) => {
    const status: TravelerStatus = req.query.status === "active" ? "active" : "veteran";
    const perks = MILITARY_AIRLINES.filter((a) => a.iata && a.quick.status === "operating").map((a) => perkFor(a, status));
    res.json({ status, perks, notes: perksAndNotes([], status).notes, verified: MILITARY_FARES_VERIFIED });
  });

  /** The example search for the empty page (?status=active|veteran): checked daily, results [] when there's none. */
  app.get("/api/travel/example", requireHostSession, async (req, res) => {
    try {
      await schemaIsReady();
      res.set("Cache-Control", "no-store");
      res.json(await travelExample(req.query.status === "active" ? "active" : "veteran"));
    } catch (err) { send(res, err); }
  });

  /** "Have us call" on one result of one of their searches. */
  app.post("/api/travel/calls", requireHostSession, async (req, res) => {
    try {
      await schemaIsReady();
      // Their top picks: { flights: [{ searchId, i }, ...] } in their order, 1 to 3. One call per airline.
      if (Array.isArray(req.body?.flights)) {
        const refs = (req.body.flights as unknown[]).map((f) => ({ searchId: Number((f as { searchId?: unknown })?.searchId), i: Number((f as { i?: unknown })?.i) }));
        if (refs.some((r) => !Number.isInteger(r.searchId) || !Number.isInteger(r.i) || r.i < 0)) throw new HttpError(400, "Pick a flight first.");
        const calls = await requestCalls(emailOf(req), refs);
        return void res.status(201).json({ calls, callsLive: await callsLive() });
      }
      const searchId = Number(req.body?.searchId);
      const i = Number(req.body?.i);
      if (!Number.isInteger(searchId) || !Number.isInteger(i) || i < 0) throw new HttpError(400, "Pick a flight first.");
      res.status(201).json(await requestCall(emailOf(req), searchId, i));
    } catch (err) { send(res, err); }
  });

  /** Their call requests, newest first; a call that's under way is checked on the way out. */
  app.get("/api/travel/calls", requireHostSession, async (req, res) => {
    try {
      await schemaIsReady();
      const rows = await db.select().from(travelCalls).where(and(eq(travelCalls.ownerEmail, emailOf(req)), eq(travelCalls.kind, "flight"))).orderBy(desc(travelCalls.createdAt)).limit(20);
      const fresh = await Promise.all(rows.map((c) => refresh(c).catch(() => c)));
      res.json({ calls: fresh.map(viewOf), callsLive: await callsLive() });
    } catch (err) { send(res, err); }
  });

  // ---- Admin: the gate, and the one test call -----------------------------------------------------------------
  app.get("/api/admin/travel", requireAdmin, async (_req, res) => {
    res.set("Cache-Control", "no-store");
    await schemaIsReady();
    await loadIds();
    const calls = await db.select().from(travelCalls).orderBy(desc(travelCalls.createdAt)).limit(30);
    const searches = await db.select({ id: travelSearches.id, cached: travelSearches.cached, kind: travelSearches.kind }).from(travelSearches).where(gte(travelSearches.createdAt, dayStart()));
    // Read-only look at ElevenAgents: whether the Agents key can read, and the numbers labelled for travel (the
    // workspace is shared, so others' numbers are only counted, never listed).
    let agents: { read: boolean | null; error: string; travelNumbers: { id: string; label: string; last4: string; provider: string; assigned: boolean }[]; otherNumbers: number } = { read: null, error: "", travelNumbers: [], otherNumbers: 0 };
    if (agentsKey()) {
      const r = await eleven("/v1/convai/phone-numbers").catch(() => null);
      if (!r) agents = { ...agents, read: false, error: "Couldn't reach ElevenLabs." };
      else if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { detail?: { message?: string } | string };
        agents = { ...agents, read: false, error: (typeof j.detail === "string" ? j.detail : j.detail?.message ?? `HTTP ${r.status}`).slice(0, 200) };
      } else {
        const list = ((await r.json().catch(() => [])) as { phone_number_id?: string; label?: string; provider?: string; phone_number?: string; assigned_agent?: unknown }[]) ?? [];
        const ours = list.filter((n) => /\btravel\b/i.test(n.label ?? ""));
        agents = {
          read: true,
          error: "",
          travelNumbers: ours.map((n) => ({ id: String(n.phone_number_id ?? ""), label: String(n.label ?? ""), last4: String(n.phone_number ?? "").replace(/\D/g, "").slice(-4), provider: String(n.provider ?? ""), assigned: !!n.assigned_agent })),
          otherNumbers: list.length - ours.length,
        };
      }
    }
    res.json({
      callsOn: await callsOn(),
      agents,
      testNumber: (await testNumber()) ? "set" : "",
      configured: { parallel: !!parallelKey(), agentsKey: !!agentsKey(), travelAgent: !!travelAgent(), travelPhone: !!travelPhone() },
      today: { searches: searches.length, paidSearches: searches.filter((s) => !s.cached).length, hotelSearches: searches.filter((s) => s.kind === "hotel").length },
      calls: calls.map((c) => ({ kind: c.kind || "flight", ...(viewAny(c) as object), who: c.ownerEmail.replace(/^(.).*@/, "$1***@"), durationSec: c.durationSec, calledNumber: c.calledNumber ? "set" : "" })),
    });
  });

  /**
   * One-time setup, after the Agents key is in and the Twilio number is imported in ElevenAgents: makes the travel
   * agent (if there isn't one) with the overrides it needs and a 25-minute cap (airline hold times), and picks the
   * imported number (the one labelled "travel", else the only one). Places no call. Body: { phoneId? } to choose.
   */
  app.post("/api/admin/travel/setup", requireAdmin, async (req, res) => {
    try {
      if (!agentsKey()) throw new HttpError(503, "ELEVENLABS_AGENTS_API_KEY isn't set.");
      await loadIds();
      let agent = travelAgent();
      if (!agent) {
        const r = await eleven("/v1/convai/agents/create", {
          method: "POST",
          body: JSON.stringify({
            name: "MilitaryVoices travel caller",
            conversation_config: {
              agent: {
                language: "en",
                first_message: "Hi, I'm an automated assistant calling on behalf of a traveler. I'm not booking today, just asking about a fare.",
                prompt: { prompt: "You are an automated phone assistant for MilitaryVoices.io asking an airline about one fare. Each call brings its own instructions. Never give any personal detail, and never book, pay or agree to anything." },
              },
              conversation: { max_duration_seconds: 1500 },
            },
            platform_settings: { overrides: { conversation_config_override: { agent: { first_message: true, prompt: { prompt: true } } } } },
          }),
        });
        const j = (await r.json().catch(() => ({}))) as { agent_id?: string; detail?: unknown };
        if (!r.ok || !j.agent_id) throw new HttpError(502, `ElevenLabs didn't make the agent (${r.status} ${JSON.stringify(j.detail ?? "").slice(0, 200)}).`);
        agent = j.agent_id;
        await storage.setSetting("travel:agent-id", agent);
      }
      const want = String(req.body?.phoneId ?? "").trim();
      let phone = want || travelPhone();
      const list = await eleven("/v1/convai/phone-numbers");
      const numbers = list.ok ? ((await list.json().catch(() => [])) as { phone_number_id?: string; label?: string; provider?: string; phone_number?: string }[]) : [];
      // The ElevenLabs workspace is shared with other projects' agents and numbers: pick ours by its label only.
      if (!phone) phone = numbers.find((n) => /\btravel\b/i.test(n.label ?? ""))?.phone_number_id ?? "";
      if (phone && !numbers.some((n) => n.phone_number_id === phone)) throw new HttpError(400, "That number isn't in ElevenAgents.");
      if (phone) await storage.setSetting("travel:phone-id", phone);
      await loadIds();
      res.json({
        agent: !!travelAgent(),
        phone: !!travelPhone(),
        // Only ours by name; the shared workspace's other numbers are only counted.
        number: numbers.filter((n) => n.phone_number_id === travelPhone()).map((n) => ({ id: n.phone_number_id, label: n.label, last4: String(n.phone_number ?? "").replace(/\D/g, "").slice(-4) }))[0] ?? null,
        otherNumbers: numbers.filter((n) => n.phone_number_id !== travelPhone()).length,
        ready: agentsReady(),
        callsOn: await callsOn(),
      });
    } catch (err) { send(res, err); }
  });

  /** Places one waiting call. Still refuses unless travel:calls is "on". */
  app.post("/api/admin/travel/calls/:id/place", requireAdmin, async (req, res) => {
    try {
      await schemaIsReady();
      res.json(viewAny(await placeCall(Number(req.params.id))));
    } catch (err) { send(res, err); }
  });

  /** Reads one call back from ElevenLabs now (and writes the report if it has ended), with the transcript. */
  app.get("/api/admin/travel/calls/:id", requireAdmin, async (req, res) => {
    try {
      await schemaIsReady();
      const [c] = await db.select().from(travelCalls).where(eq(travelCalls.id, Number(req.params.id))).limit(1);
      if (!c) throw new HttpError(404, "No such call.");
      const row = await refresh(c);
      res.json({ kind: row.kind || "flight", ...(viewAny(row) as object), transcript: row.transcript, durationSec: row.durationSec });
    } catch (err) { send(res, err); }
  });
}
