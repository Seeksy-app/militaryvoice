import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import { Link, useSearch } from "wouter";
import { Armchair, Calculator, CircleHelp, Check, ChevronLeft, ChevronRight, Clock, Coffee, ExternalLink, IdCard, Luggage, Percent, Phone, Plane, ShieldCheck } from "lucide-react";
import { NavBar } from "@/components/NavBar";
import { SiteFooter } from "@/components/SiteFooter";
import { BrandLogo, phoneText } from "@/components/TravelParts";
import { airlineLogo } from "@/lib/brandLogos";
import { airlineColor, airlineName, airlineSite, checkedOn, membershipLabel, perkTags, type Perk } from "@/lib/travelPerks";
import {
  MILITARY_AIRLINES, MILITARY_BAG_FEES, MILITARY_CALL_DESKS, MILITARY_FARES_VERIFIED, MILITARY_PUBLIC, hubFor, perkFor,
  type HubStatus, type Membership, type MilitaryAirline,
} from "@shared/militaryFares";
import { AMERICAN_FORCES_TRAVEL, IDS_ACCEPTED, TSA_PRECHECK } from "@shared/travelNotes";

/**
 * The public Military & Veteran Travel Benefits Hub (Andrew, 28 Nov 2026: "Yes, build it"): every airline perk we've
 * checked, by who you are and what you want, each with the date it was checked. No sign-in. It reads only the shared
 * research (shared/militaryFares.ts, shared/travelNotes.ts): the public text is Engineering's clean fields, so nothing
 * is stripped here. "None stated" / "Not stated" are shown as the airline leaves it, never filled in.
 * ?as=veteran|active|spouse|retiree, ?for=all|bags|fare|boarding|lounges, ?airline=MX opens one airline.
 */
const NAVY = "#053877";
const PATH = "/military-travel-benefits";
const AS: [HubStatus, string, string][] = [["veteran", "Veteran", "veteran"], ["active", "Active duty", "service member on active duty"], ["spouse", "Spouse or family", "spouse or family member"], ["retiree", "Retiree", "military retiree"]];
const FOR_WHO: Record<HubStatus, string> = { veteran: "For a veteran", active: "For active duty", spouse: "For a spouse or family member", retiree: "For a retiree" };
type For = "all" | "bags" | "fare" | "boarding" | "lounges";
const FOR: [For, string, ComponentType<{ className?: string }> | null][] = [["all", "Everything", null], ["bags", "Free bags", Luggage], ["fare", "Fare discount", Percent], ["boarding", "Early boarding", Armchair], ["lounges", "Lounges", Coffee]];
const NOTHING = /^(none|not stated|not confirmed|not covered|normal fees|no perk|nothing)\b/i;
const card = "rounded-2xl border border-border bg-card";
const navyText = "text-[#053877] dark:text-white";

type Row = ReturnType<typeof rowFor>;
const AIRLINES = MILITARY_AIRLINES.filter((a) => a.iata && MILITARY_PUBLIC[a.iata]);

function rowFor(a: MilitaryAirline, as: HubStatus) {
  const hub = hubFor(a.iata, as);
  const name = airlineName(a.iata, a.airline);
  const boarding = NOTHING.test(hub.boarding) ? "" : hub.boarding;
  const lounge = NOTHING.test(hub.lounge) ? "" : hub.lounge;
  if (as === "spouse") {
    const w = hub.spouse?.withMember ?? "";
    const alone = hub.spouse?.alone ?? "";
    const has = !!w && !NOTHING.test(w);
    const bags = has && /bag/i.test(w) && !/no (free )?bags?|no bag perk|bags not stated/i.test(w);
    const fare = has && /%|fare/i.test(w + " " + alone) && !/no (military )?fare/i.test(w);
    return { a, name, hub, has, headline: has ? w : "", perks: [] as [ComponentType<{ className?: string }>, string][], claim: null, freeBags: bags ? Number(/(\d+) free bags/i.exec(w)?.[1] ?? 0) : 0, member: false, bagFees: MILITARY_BAG_FEES[a.iata] ?? null, fit: { bags, fare, boarding: !!boarding, lounges: !!lounge } };
  }
  // Fares and bags in a few words, from the same helpers the creator Travel page uses. A retiree rides the veteran
  // line unless the airline names retirees; where it does and the veteran line has nothing (Cape Air, Air Canada),
  // the retiree gets the active-duty bags and no fare, as those airlines' pages say.
  const base = as === "active" ? "active" : "veteran";
  let t = perkTags(perkFor(a, base) as Perk, base);
  // The veteran line on Cape Air and Air Canada is "retirees only": not a veteran perk, and a retiree gets the real one below.
  if (t && /retirees only/i.test(`${t.fare ?? ""} ${t.bags ?? ""}`)) t = { ...t, fare: /retirees only/i.test(t.fare ?? "") ? null : t.fare, bags: /retirees only/i.test(t.bags ?? "") ? null : t.bags, freeBags: /retirees only/i.test(t.bags ?? "") ? 0 : t.freeBags };
  if (as === "retiree" && hub.retireeNamed && !t?.fare && !t?.bags) {
    const act = perkTags(perkFor(a, "active") as Perk, "active");
    t = act ? { ...act, fare: null, phone: false } : t;
  }
  const perks: [ComponentType<{ className?: string }>, string][] = [];
  if (t?.fare) perks.push([Percent, t.fare]);
  if (t?.phone) perks.push([Phone, "Military fare by phone"]);
  if (t?.bags) perks.push([Luggage, t.bags]);
  if (boarding) perks.push([Armchair, boarding]);
  if (lounge) perks.push([Coffee, lounge]);
  const flying = a.quick.status === "operating";
  const has = flying && perks.length > 0;
  return {
    a, name, hub, has, headline: perks[0]?.[1] ?? "", perks: perks.slice(1), claim: hub.claim, freeBags: t?.freeBags ?? 0, member: !!t?.member,
    bagFees: MILITARY_BAG_FEES[a.iata] ?? null, fit: { bags: !!t?.bags, fare: !!(t?.fare || t?.phone), boarding: !!boarding, lounges: !!lounge },
  };
}

function useParams() {
  const search = useSearch();
  const q = new URLSearchParams(search);
  const as = (AS.find(([k]) => k === q.get("as"))?.[0] ?? "veteran") as HubStatus;
  const fr = (FOR.find(([k]) => k === q.get("for"))?.[0] ?? "all") as For;
  const airline = AIRLINES.find((a) => a.iata === (q.get("airline") ?? "").toUpperCase())?.iata ?? "";
  const href = (o: Partial<Record<"as" | "for" | "airline", string>>) => {
    const p = new URLSearchParams();
    const next = { as, for: fr, airline, ...o };
    if (next.as !== "veteran") p.set("as", next.as);
    if (next.for !== "all") p.set("for", next.for);
    if (next.airline) p.set("airline", next.airline);
    const s = p.toString();
    return s ? `${PATH}?${s}` : PATH;
  };
  return { as, fr, airline, href };
}

const TITLE = "Military & veteran travel benefits by airline · MilitaryVoices.ai";
const DESCRIPTION = "Free bags, fare discounts, early boarding and lounges for veterans, active duty, spouses and retirees, airline by airline, each with the date we checked it.";
function useMeta(title: string) {
  useEffect(() => {
    const prev = document.title;
    document.title = title;
    const d = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const prevD = d?.content;
    if (d) d.content = DESCRIPTION;
    return () => { document.title = prev; if (d && prevD != null) d.content = prevD; };
  }, [title]);
}

function Chip({ on, href, children, testid }: { on: boolean; href: string; children: ReactNode; testid: string }) {
  return (
    <Link href={href} aria-current={on ? "true" : undefined} data-testid={testid}
      className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[13.5px] font-semibold transition-colors ${on ? "bg-[#053877] text-white dark:bg-white dark:text-[#053877]" : "border border-border bg-card text-foreground/80 hover:bg-muted"}`}>
      {children}
    </Link>
  );
}

function Filters({ as, fr, href }: ReturnType<typeof useParams>) {
  const label = "w-full text-[12px] font-bold uppercase tracking-[0.06em] text-muted-foreground sm:w-28 sm:shrink-0";
  return (
    <div className={`${card} grid gap-3 p-4`}>
      <div className="flex flex-wrap items-center gap-2"><span className={label}>I am a</span>
        {AS.map(([k, l]) => <Chip key={k} on={as === k} href={href({ as: k, airline: "" })} testid={`hub-as-${k}`}>{l}</Chip>)}
      </div>
      <div className="flex flex-wrap items-center gap-2"><span className={label}>Looking for</span>
        {FOR.map(([k, l, I]) => <Chip key={k} on={fr === k} href={href({ for: k, airline: "" })} testid={`hub-for-${k}`}>{I && <I className="h-4 w-4" />}{l}</Chip>)}
      </div>
    </div>
  );
}

// Lufthansa's line is "Via WeSalute" with no free-or-paid answer in either page (membership "none" on purpose): say WeSalute, not "Nothing to join".
function Badge({ m, line }: { m?: Membership | null; line?: string }) {
  const label = membershipLabel(m ?? "none") || (/WeSalute/.test(line ?? "") ? "Via WeSalute" : "Nothing to join");
  const tone = m === "paid" ? "bg-[#FFF3D6] text-[#7a4f00] dark:bg-[#F0A71F]/20 dark:text-[#F0A71F]" : m === "free" || m === "either" ? "bg-[#ecf7f0] text-[#14532d] dark:bg-emerald-400/15 dark:text-emerald-300" : "bg-muted text-muted-foreground";
  return <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${tone}`}>{label}</span>;
}

function Logo({ iata, name, big }: { iata: string; name: string; big?: boolean }) {
  return (
    <span className="flex items-center" style={{ height: big ? 34 : 26, maxWidth: big ? 160 : 120 }}>
      <BrandLogo src={airlineLogo(iata)} name={name} color={airlineColor(iata)} className="h-full w-auto max-w-full" textClass={`${big ? "text-[22px]" : "text-[17px]"} font-extrabold leading-none tracking-tight dark:!text-white`} />
    </span>
  );
}

const Checked = ({ d, children }: { d: string; children?: ReactNode }) => (
  <span className="flex items-center gap-1 text-[12px] text-muted-foreground"><Clock className="h-3.5 w-3.5 shrink-0" /><span>{children ?? "Last checked"} {checkedOn(d)}</span></span>
);

// A perk we only read in a search snippet (the airline's page blocked us): never a flat fact, always its own note (PM, 28 Nov).
const CheckNote = ({ text }: { text: string }) => (
  <p className="mt-2.5 flex items-start gap-1.5 rounded-lg bg-muted/60 px-2.5 py-1.5 text-pretty text-[12px] leading-snug text-muted-foreground" data-testid="hub-check">
    <CircleHelp className="mt-px h-3.5 w-3.5 shrink-0" />{text}
  </p>
);

function AirlineCard({ r, as, href }: { r: Row; as: HubStatus; href: string }) {
  const small = as === "spouse" ? (r.hub.spouse?.alone && !/^not stated$/i.test(r.hub.spouse.alone) ? `Flying alone: ${r.hub.spouse.alone}` : "") : r.claim?.line ?? "";
  return (
    <Link href={href} className={`${card} flex flex-col p-4 transition-colors hover:border-[#b9cdea] dark:hover:border-white/30`} data-testid={`hub-card-${r.a.iata}`}>
      <div className="flex items-center justify-between gap-2">
        <Logo iata={r.a.iata} name={r.name} />
        {as !== "spouse" && <Badge m={r.claim?.membership} line={r.claim?.line} />}
      </div>
      <p className="mt-3 text-pretty text-[16px] font-bold leading-snug text-foreground">{r.headline}</p>
      {r.perks.length > 0 && (
        <ul className="mt-2 grid gap-1.5">
          {r.perks.map(([I, t]) => <li key={t} className="flex items-start gap-1.5 text-[13px] leading-snug text-foreground/80"><I className={`mt-px h-3.5 w-3.5 shrink-0 ${navyText}`} /><span className="line-clamp-2 text-pretty">{t}</span></li>)}
        </ul>
      )}
      {small && <p className="mt-2.5 text-pretty text-[12.5px] leading-snug text-muted-foreground">{small}</p>}
      {r.hub.check && <CheckNote text={r.hub.check} />}
      <div className="mt-auto flex items-center justify-between gap-2 pt-3.5">
        <Checked d={r.a.last_verified} />
        <span className={`flex items-center text-[13px] font-semibold ${navyText}`}>Details<ChevronRight className="h-4 w-4" /></span>
      </div>
    </Link>
  );
}

// What free bags save you: the bags you'd pay for anywhere else, × flights, less a membership if you name one.
function Calc({ rows }: { rows: Row[] }) {
  const options = rows.filter((r) => r.has && r.freeBags > 0 && r.bagFees?.first != null);
  const [pick, setPick] = useState("");
  const [bags, setBags] = useState(2);
  const [trips, setTrips] = useState(2);
  const [member, setMember] = useState("");
  const r = options.find((o) => o.a.iata === pick) ?? options[0];
  const field = "mt-1 h-9 w-full rounded-lg border border-border bg-background px-2.5 text-[13.5px] font-semibold text-foreground";
  const lbl = "text-[12px] font-semibold text-muted-foreground";
  let body: ReactNode = <p className="mt-2 text-pretty text-[13px] text-muted-foreground">No airline in our research gives this choice free bags with a listed fee.</p>;
  if (r?.bagFees) {
    const f = r.bagFees;
    const free = Math.min(bags, r.freeBags);
    const fees = [f.first, f.second].slice(0, free);
    const known = fees.every((x) => x != null);
    const perFlight = fees.reduce<number>((n, x) => n + (x ?? 0), 0);
    const flights = trips * 2;
    const cost = Number(member) || 0;
    const total = perFlight * flights - cost;
    const parts = fees.map((x, i) => `${i ? "2nd" : "1st"} bag $${x}`).join(" + ");
    body = (
      <>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <label className="col-span-2 block"><span className={lbl}>Airline</span>
            <select className={field} value={r.a.iata} onChange={(e) => setPick(e.target.value)} data-testid="hub-calc-airline">
              {options.map((o) => <option key={o.a.iata} value={o.a.iata}>{o.name}</option>)}
            </select>
          </label>
          <label className="block"><span className={lbl}>Bags each flight</span>
            <select className={field} value={bags} onChange={(e) => setBags(Number(e.target.value))}><option value={1}>1</option><option value={2}>2</option></select>
          </label>
          <label className="block"><span className={lbl}>Round trips a year</span>
            <input className={field} type="number" inputMode="numeric" min={1} max={52} value={trips} onChange={(e) => setTrips(Math.max(1, Math.min(52, Number(e.target.value) || 1)))} />
          </label>
          {r.member && (
            <label className="col-span-2 block"><span className={lbl}>Your WeSalute+ membership, $ a year</span>
              <input className={field} type="number" inputMode="decimal" min={0} placeholder="$ a year" value={member} onChange={(e) => setMember(e.target.value)} />
            </label>
          )}
        </div>
        <div className="mt-3 rounded-xl bg-[#f5f8fd] px-3 py-2.5 dark:bg-white/[0.06]">
          <p className={`text-[24px] font-extrabold leading-none ${navyText}`} data-testid="hub-calc-total">{known ? `$${Math.max(0, total).toLocaleString()}` : "Fee not listed"}<span className="ml-1.5 text-[13px] font-semibold text-muted-foreground">{known ? "a year on bags" : ""}</span></p>
          {known && <p className="mt-1.5 text-pretty text-[12px] leading-snug text-muted-foreground">{parts}, × {flights} flights{cost ? `, less $${cost} membership` : r.member ? ", before your membership" : ""}.</p>}
        </div>
        <p className="mt-2 text-pretty text-[11.5px] leading-snug text-muted-foreground">{r.name}'s own price, checked {checkedOn(f.verified)}. {f.note}</p>
      </>
    );
  }
  return (
    <section className={`${card} p-4`}>
      <h2 className="flex items-center gap-2 text-[15px] font-bold"><Calculator className={`h-4 w-4 ${navyText}`} />What free bags save you</h2>
      {body}
    </section>
  );
}

// TSA's own wording, narrow on purpose (PM): the caveat is shown as written.
const TSA_FOR: HubStatus[][] = [["active"], ["spouse"], ["spouse"], ["veteran", "retiree"]];
function Tsa({ as }: { as: HubStatus }) {
  return (
    <section className={`${card} p-4`}>
      <h2 className="flex items-center gap-2 text-[15px] font-bold"><ShieldCheck className={`h-4 w-4 ${navyText}`} />{TSA_PRECHECK.title}</h2>
      <ul className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
        {TSA_PRECHECK.items.map((t, i) => {
          const mine = TSA_FOR[i]?.includes(as);
          return (
            <li key={t.who} className={`rounded-xl px-2.5 py-2 ${mine ? "bg-[#f5f8fd] ring-1 ring-inset ring-[#b9cdea] dark:bg-white/[0.06] dark:ring-white/20" : ""}`}>
              <p className="text-pretty text-[13px] font-semibold leading-snug">{t.who}</p>
              <p className={`mt-0.5 text-[12.5px] font-bold ${t.what.startsWith("Free") ? "text-[#14532d] dark:text-emerald-300" : "text-[#7a4f00] dark:text-[#F0A71F]"}`}>{t.what}</p>
              <p className="mt-0.5 text-pretty text-[12px] leading-snug text-muted-foreground">{t.proof}</p>
            </li>
          );
        })}
      </ul>
      <p className="mt-2.5 text-pretty text-[12px] leading-snug text-muted-foreground">{TSA_PRECHECK.caveat}</p>
      <p className="mt-2.5 flex flex-wrap items-center gap-x-1"><Checked d={TSA_PRECHECK.last_verified}><a href={TSA_PRECHECK.sources[0]} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">tsa.gov</a>, checked</Checked></p>
    </section>
  );
}

function Aft() {
  const n = AMERICAN_FORCES_TRAVEL;
  return (
    <section className={`${card} p-4`}>
      <h2 className="flex items-center gap-2 text-[15px] font-bold"><Plane className={`h-4 w-4 ${navyText}`} />{n.title}</h2>
      <dl className="mt-2.5 grid gap-2">
        {n.items.map((t) => (
          <div key={t.who}><dt className="text-pretty text-[13px] font-semibold leading-snug">{t.who}</dt><dd className="mt-0.5 text-pretty text-[12px] leading-snug text-muted-foreground">{t.what}. {t.proof}.</dd></div>
        ))}
      </dl>
      <p className="mt-2.5 text-pretty text-[12px] leading-snug text-muted-foreground">{n.caveat}</p>
      <p className="mt-2.5"><Checked d={n.last_verified}><a href={n.sources[0]} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">americanforcestravel.com</a>, checked</Checked></p>
    </section>
  );
}

function Ids() {
  const rows = Object.entries(IDS_ACCEPTED);
  return (
    <section className={`${card} p-4`}>
      <h2 className="flex items-center gap-2 text-[15px] font-bold"><IdCard className={`h-4 w-4 ${navyText}`} />IDs the airlines name</h2>
      <dl className="mt-2.5 grid gap-2">
        {rows.map(([iata, x]) => (
          <div key={iata}><dt className="text-[13px] font-semibold">{airlineName(iata, iata)}</dt><dd className="mt-0.5 text-pretty text-[12px] leading-snug text-muted-foreground">{x.ids}</dd></div>
        ))}
      </dl>
      <p className="mt-2.5 text-pretty text-[12px] leading-snug text-muted-foreground">For the others, each airline's Details says what to show.</p>
    </section>
  );
}

function Cta() {
  return (
    <section className="rounded-2xl bg-[#053877] p-4 text-white dark:bg-[#0b2a5c]">
      <h2 className="flex items-center gap-2 text-[15px] font-bold"><Plane className="h-4 w-4" />Planning a trip?</h2>
      <p className="mt-1 text-pretty text-[13px] leading-snug text-white/80">Members search real flights with these perks in the price. Free to join.</p>
      <a href="/signup" className="mt-3 inline-flex h-9 items-center rounded-full bg-white px-4 text-[13.5px] font-bold text-[#053877]" data-testid="hub-cta-signup">Search flights free</a>
    </section>
  );
}

function Hub({ p, rows }: { p: ReturnType<typeof useParams>; rows: Row[] }) {
  const fits = (r: Row) => p.fr === "all" || r.fit[p.fr];
  const shown = rows.filter((r) => r.has && fits(r));
  const none = rows.filter((r) => !r.has);
  const who = AS.find(([k]) => k === p.as)![2];
  return (
    <main className="mx-auto w-full max-w-[1180px] flex-1 px-4 pb-12 pt-6 sm:px-6">
      <h1 className="text-balance text-[26px] font-extrabold tracking-tight sm:text-[32px]">Military & veteran travel benefits</h1>
      <p className="mt-1 text-pretty text-[14.5px] text-muted-foreground">Every airline perk we've checked, each with its date. Last full check {checkedOn(MILITARY_FARES_VERIFIED)}.</p>
      <div className="mt-4"><Filters {...p} /></div>
      <div className="mt-5 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-5">
        <div>
          <p className="mb-2.5 text-[13px] font-semibold text-muted-foreground">{shown.length} airline{shown.length === 1 ? "" : "s"}</p>
          {shown.length ? (
            <div className="grid gap-3 sm:grid-cols-2">{shown.map((r) => <AirlineCard key={r.a.iata} r={r} as={p.as} href={p.href({ airline: r.a.iata })} />)}</div>
          ) : (
            <p className={`${card} px-4 py-6 text-center text-[14px] text-muted-foreground`}>None in our research for this choice yet.</p>
          )}
          {p.fr === "all" && none.length > 0 && (
            <div className="mt-3 rounded-2xl border border-dashed border-border px-4 py-3">
              <p className="text-[13px] font-semibold text-foreground/80">No perk stated for a {who}</p>
              <p className="mt-1 text-pretty text-[13px] leading-relaxed text-muted-foreground">
                {none.map((r, i) => <span key={r.a.iata}>{i > 0 && " · "}<Link href={p.href({ airline: r.a.iata })} className="hover:text-foreground hover:underline">{r.name}</Link></span>)}
              </p>
            </div>
          )}
        </div>
        <aside className="grid gap-3 lg:pb-24">
          <Calc key={p.as} rows={rows} />
          <Cta />
        </aside>
      </div>
      <h2 className="mt-8 text-balance text-[18px] font-bold tracking-tight">Beyond the airlines</h2>
      <div className="mt-3 grid items-start gap-3 lg:grid-cols-2">
        <div className="lg:col-span-2"><Tsa as={p.as} /></div>
        <Aft />
        <Ids />
      </div>
      <p className="mt-8 text-pretty text-[12px] text-muted-foreground">We read each airline's own pages. Rules change, so confirm with the airline before you fly.</p>
    </main>
  );
}

function Profile({ p, r }: { p: ReturnType<typeof useParams>; r: Row }) {
  const { a, hub } = r;
  const desk = p.as === "active" ? MILITARY_CALL_DESKS[a.iata] : undefined;
  const ids = IDS_ACCEPTED[a.iata];
  const fees = MILITARY_BAG_FEES[a.iata];
  const site = airlineSite(a.iata);
  const items: [string, ReactNode][] = [];
  if (p.as === "spouse" && hub.spouse) {
    items.push(["With the member", hub.spouse.withMember], ["Flying alone", hub.spouse.alone], ["What to show", hub.spouse.show]);
  } else if (hub.claim) {
    items.push(["How to claim it", <span className="flex flex-wrap items-center gap-2">{hub.claim.line}<Badge m={hub.claim.membership} line={hub.claim.line} /></span>]);
  }
  items.push(["Boarding", hub.boarding], ["Lounges", hub.lounge]);
  if (desk) items.push(["Call", <span><a href={`tel:${desk.phone}`} className={`font-semibold ${navyText} hover:underline`}>{phoneText(desk.phone)}</a> · {desk.desk}{desk.hours ? ` · ${desk.hours}` : ""}</span>]);
  if (ids) items.push(["IDs they name", <span>{ids.ids}{ids.where && !/^not stated$/i.test(ids.where) ? <span className="text-muted-foreground"> · {ids.where}</span> : null}</span>]);
  if (fees && (fees.first != null || fees.second != null)) items.push(["Bags for everyone else", <span>1st bag {fees.first != null ? `$${fees.first}` : "not listed"}, 2nd bag {fees.second != null ? `$${fees.second}` : "not listed"}<span className="block text-[12.5px] text-muted-foreground">{fees.note}</span></span>]);
  return (
    <main className="mx-auto w-full max-w-[820px] flex-1 px-4 pb-12 pt-5 sm:px-6">
      <Link href={p.href({ airline: "" })} className={`inline-flex items-center gap-1 text-[13.5px] font-semibold ${navyText}`} data-testid="hub-back"><ChevronLeft className="h-4 w-4" />All airlines</Link>
      <div className={`${card} mt-3 p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Logo iata={a.iata} name={r.name} big />
          {a.booking_url && (
            <a href={a.booking_url} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-3.5 text-[13.5px] font-semibold text-foreground/80 hover:bg-muted" data-testid="hub-airline-page">
              {site ?? `${r.name}'s page`}<ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {AS.map(([k, l]) => <Chip key={k} on={p.as === k} href={p.href({ as: k })} testid={`hub-profile-as-${k}`}>{l}</Chip>)}
        </div>
        <h1 className="mt-4 text-pretty text-[18px] font-bold leading-snug" data-testid="hub-profile-text">{hub.text}</h1>
        {hub.check && <CheckNote text={hub.check} />}
        <p className="mt-2 flex items-center gap-1 text-[12.5px] text-muted-foreground"><Check className="h-3.5 w-3.5 text-[#14532d] dark:text-emerald-300" />{FOR_WHO[p.as]} · last checked {checkedOn(a.last_verified)}</p>
      </div>
      <dl className={`${card} mt-3 overflow-hidden`}>
        {items.map(([k, v], i) => (
          <div key={k} className={`px-5 py-3.5 sm:grid sm:grid-cols-[170px_minmax(0,1fr)] sm:gap-4 ${i ? "border-t border-border" : ""}`}>
            <dt className="text-[13px] font-semibold text-muted-foreground">{k}</dt>
            <dd className="mt-0.5 text-pretty text-[14px] leading-relaxed text-foreground sm:mt-0">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3"><Cta /></div>
      <p className="mt-6 text-pretty text-[12px] text-muted-foreground">From {r.name}'s own pages. Rules change, so confirm with the airline before you fly.</p>
    </main>
  );
}

export default function TravelBenefits() {
  const p = useParams();
  const rows = useMemo(() => AIRLINES.map((a) => rowFor(a, p.as)), [p.as]);
  const open = p.airline ? rows.find((r) => r.a.iata === p.airline) : undefined;
  useMeta(open ? `${open.name} military & veteran benefits · MilitaryVoices.ai` : TITLE);
  useEffect(() => { window.scrollTo(0, 0); }, [p.airline]);
  return (
    <div className="flex min-h-screen flex-col bg-[#f6f7f9] text-foreground dark:bg-background">
      <NavBar />
      {open ? <Profile p={p} r={open} /> : <Hub p={p} rows={rows} />}
      <SiteFooter />
    </div>
  );
}
