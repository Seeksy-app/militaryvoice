import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { BrandMark } from "@/components/BrandMark";
import { ExternalLink, Heart, MessageCircle, Eye, Star, ShieldCheck, Film, Image as ImageIcon, Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

// The body of a creator's profile: nine numbered sections down the page and a
// contents list that follows you. Brand managers read a profile top to bottom
// once and then jump straight back to the part they argue about, so the
// contents list is the navigation, not a decoration.

type W = { name: string; pct: number };
type Person = { handle: string; name: string; picture: string; followers: number | null; url: string; platform: string };
type Audience = {
  credibility: number | null; credibilityClass: string;
  types: { real: number | null; massFollowers: number | null; influencers: number | null; suspicious: number | null };
  reachability: W[]; femalePct: number | null; malePct: number | null; ages: W[];
  genderPerAge: { name: string; male: number; female: number }[];
  ethnicities: W[]; languages: W[]; countries: W[]; states: W[]; cities: W[];
  interests: (W & { affinity: number | null; brands: W[] })[];
  brandAffinity: W[]; notable: Person[]; notableRatio: number | null; lookalikes: Person[];
};
type Post = { url: string; date: string; text: string; thumb: string; video?: string; likes: number | null; comments: number | null; views: number | null; kind: string };
export type Profile = {
  platform: string; handle: string; fetchedAt: string;
  identity: { name: string; bio: string; picture: string; followers: number | null; following: number | null; posts: number | null; totalViews: number | null; verified: boolean; creatorType: string; category: string; country: string; since: string; links: string[] };
  signals: { engagementRate: number | null; engagementBasis: string; lastPostAt: string | null; postsPerWeek: number | null; growth6m: number | null; incomeMin: number | null; incomeMax: number | null; topCountry: W | null; femalePct: number | null; malePct: number | null; realReach: number | null; realPct: number | null; credibility: number | null };
  audiences: Partial<Record<"followers" | "likers" | "commenters", Audience | null>>;
  growth: { monthsAgo: number; pct: number }[];
  postsPerMonth: { key: string; label: string; count: number }[];
  posts: Post[];
  content: {
    reelsPct: number | null; shortsPct: number | null; likesMedian: number | null; commentsMedian: number | null; reelsMedianViews: number | null; reelsAvgViews: number | null;
    avgViewsLong: number | null; avgViewsShorts: number | null; medianViewsLong: number | null; medianViewsShorts?: number | null; engagementLong: number | null; engagementShorts: number | null;
    lastLongVideo: string; lastShort: string; hashtags: { name: string; count: number }[]; keywords: string[]; categories: string[]; niches: string[];
    promotesAffiliates: boolean | null; hasMerch: boolean | null;
  };
  brands: {
    pastSponsors: { handle: string; posts: number | null; firstSeen: string; lastSeen: string }[];
    sponsoredPosts: { url: string; date: string; text: string; thumb: string; kind: string }[];
    mentioned: string[]; collaborators: string[];
  };
};

const NAVY = "#053877";
const GOLD = "#F0A71F";

const compact = (n: number | null | undefined) =>
  n == null ? "–" : Math.abs(n) >= 1_000_000 ? `${(n / 1_000_000).toFixed(Math.abs(n) >= 10_000_000 ? 0 : 1)}M` : Math.abs(n) >= 1_000 ? `${(n / 1_000).toFixed(Math.abs(n) >= 10_000 ? 0 : 1)}K` : String(Math.round(n));
const money = (n: number | null) => (n == null ? "–" : `$${compact(n)}`);
const pctText = (n: number | null | undefined, d = 1) => (n == null ? "–" : `${n.toFixed(n >= 10 && d === 1 ? 0 : d)}%`);
const shortDate = (s: string) => (s && Number.isFinite(Date.parse(s)) ? new Date(s).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "");
function ago(s: string | null): { value: string; sub: string } | null {
  if (!s || !Number.isFinite(Date.parse(s))) return null;
  const days = Math.max(0, Math.round((Date.now() - Date.parse(s)) / 86_400_000));
  return days === 0 ? { value: "Today", sub: "posted today" } : days < 14 ? { value: `${days} day${days === 1 ? "" : "s"}`, sub: "since the last post" } : days < 60 ? { value: `${Math.round(days / 7)} weeks`, sub: "since the last post" } : { value: `${Math.round(days / 30)} months`, sub: "since the last post" };
}
const brandUrl = (platform: string, h: string) => (platform === "youtube" ? `https://youtube.com/@${h}` : platform === "tiktok" ? `https://tiktok.com/@${h}` : `https://instagram.com/${h}`);

const SECTIONS = [
  ["signals", "Decision signals", "the numbers a brand decides on"],
  ["quality", "Audience quality", "who is really watching"],
  ["growth", "Growth & trajectory", "where the account is heading"],
  ["posts", "Recent posts", "what they've put out lately"],
  ["content", "Content patterns", "how they post"],
  ["demographics", "Demographics", "gender and age"],
  ["geo", "Geography & language", "where the audience is"],
  ["brands", "Brand collaborations", "who has paid them, and who they mention"],
  ["lookalikes", "Lookalikes", "creators with an audience like this one"],
] as const;
type SectionKey = string;
/** A section of the page's own, after the profile's, in its own group in the menu (their podcast, on their own analytics). */
export type LeadSection = { key: string; title: string; sub: string; body: ReactNode };
export type MediaGroup = { title: string; sections: LeadSection[] };

function Img({ src, className, alt = "" }: { src: string; className?: string; alt?: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return null;
  return <img src={src} alt={alt} loading="lazy" onError={() => setBroken(true)} className={className} />;
}

/** A reel's first frame, for posts that come with a video and no still. */
function Frame({ src }: { src: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return null;
  return <video src={`${src}#t=0.5`} muted playsInline preload="metadata" onError={() => setBroken(true)} className="absolute inset-0 h-full w-full object-cover" />;
}

function Face({ p, size = 44 }: { p: Pick<Person, "picture" | "name">; size?: number }) {
  const [broken, setBroken] = useState(false);
  const initials = p.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";
  if (!p.picture || broken)
    return <span className="flex shrink-0 items-center justify-center rounded-full bg-[#053877]/10 font-bold text-[#053877]" style={{ width: size, height: size, fontSize: size / 2.8 }}>{initials}</span>;
  return <img src={p.picture} alt="" loading="lazy" onError={() => setBroken(true)} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
}

function Tile({ label, value, sub, star, tone, keep }: { label: string; value: ReactNode; sub?: ReactNode; star?: boolean; tone?: "good" | "warn" | "bad"; keep?: boolean }) {
  // A figure the index didn't send is left out, not printed as a dash.
  if (!keep && (value === "–" || value == null || value === "")) return null;
  const color = tone === "good" ? "text-emerald-600 dark:text-emerald-400" : tone === "warn" ? "text-[#b36b00]" : tone === "bad" ? "text-destructive" : "text-foreground";
  return (
    <div className={`-mb-px -mr-px border-b border-r border-border px-4 py-3.5 ${star ? "bg-[#f6f6fe] dark:bg-[#11163a]" : "bg-card"}`}>
      <div className={`flex items-center gap-1 text-[10.5px] font-medium uppercase tracking-[0.12em] ${star ? "text-[#4f46e5] dark:text-[#a5b4fc]" : "text-muted-foreground"}`}>
        {star && <Star className="h-3 w-3 fill-current" />} {label}
      </div>
      <div className={`mt-1.5 text-[1.375rem] font-semibold tabular-nums tracking-tight ${color}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function TileGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 overflow-hidden rounded-2xl border border-border bg-card sm:grid-cols-3 lg:grid-cols-4">{children}</div>;
}

function Bars({ items, color = NAVY, max: fixedMax }: { items: W[]; color?: string; max?: number }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">Not measured.</p>;
  const max = fixedMax ?? Math.max(1, ...items.map((i) => i.pct));
  return (
    <ul className="flex flex-col gap-2">
      {items.map((i) => (
        <li key={i.name} className="grid grid-cols-[minmax(0,10rem)_1fr_3.25rem] items-center gap-3 text-sm">
          <span className="truncate" title={i.name}>{i.name}</span>
          <span className="h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full" style={{ width: `${(i.pct / max) * 100}%`, background: color }} /></span>
          <span className="text-right tabular-nums text-muted-foreground">{pctText(i.pct)}</span>
        </li>
      ))}
    </ul>
  );
}

function Block({ title, children, className = "", tip }: { title: string; children: ReactNode; className?: string; tip?: string }) {
  return (
    <div className={className}>
      <h4 className="mb-3 flex items-center gap-1.5 text-sm font-medium">
        {title}
        {tip && (
          <Tooltip>
            <TooltipTrigger asChild><button type="button" className="text-muted-foreground hover:text-foreground" aria-label="What this means"><Info className="h-3.5 w-3.5" /></button></TooltipTrigger>
            <TooltipContent side="top" className="max-w-[18rem] text-xs leading-relaxed">{tip}</TooltipContent>
          </Tooltip>
        )}
      </h4>
      {children}
    </div>
  );
}

function Chips({ items, href }: { items: string[]; href?: (s: string) => string }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-foreground/80">
      {items.map((t) =>
        href ? (
          <a key={t} href={href(t)} target="_blank" rel="noreferrer" className="hover:text-[#053877] hover:underline">{t}</a>
        ) : (
          <span key={t}>{t}</span>
        ),
      )}
    </div>
  );
}

const INTEREST_COLORS = ["#16a34a", "#7c3aed", "#4f46e5", "#0891b2", "#d97706", "#dc2626", "#db2777", "#0d9488", "#65a30d", "#9333ea", "#2563eb", "#ea580c"];

export function CreatorProfileSections(props: {
  profile?: Profile;
  /** Sticky along the top of the reading column: back, next, add to list, close. */
  toolbar: ReactNode;
  /** Who they are, above the sections. */
  header: ReactNode;
  /** Shown in place of the sections until there is a profile (loading, locked, no account). */
  placeholder?: ReactNode;
  cardEngagement: number | null;
  scrollRoot: RefObject<HTMLElement>;
  onOpenCreator: (p: Person) => void;
  similar: ReactNode;
  /** Their own analytics (say "you"), not a brand looking at someone else ("them"). */
  own?: boolean;
  /** Sections of the page's own (their podcast): after the social ones, a group of their own in the menu. */
  media?: MediaGroup;
  /** A section of their own ahead of the profile's, numbered 01 (their social media analytics, on their own page). */
  lead?: LeadSection;
  /** A name for the numbered sections as a group (their own analytics call it Discovery); a heading over them and the contents' label. */
  groupTitle?: string;
  /**
   * Straight on the page (their own Analytics, Andrew 29 Nov: "everything should be on the page… not the insert"):
   * no rail, no numbers, the page's own scroll, a plain "On this page" list on wide screens, and Followers / Likers
   * on the heading of each section it changes. `header` comes first, under "On this page" as `headerTitle`.
   */
  flat?: { headerKey: string; headerTitle: string; /** "On this page" as a column on the left (Andrew 30 Nov: "put the menu back on the left side"; PM: the sheet and their Analytics page alike); else on the right. */ navLeft?: boolean };
}) {
  const { profile, toolbar, header, placeholder } = props;
  if (!profile) {
    return (
      <div className="min-h-full lg:grid lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label="Profile sections" className="hidden border-r border-border bg-muted/30 px-4 py-6 lg:block">
          <div className="px-2 pb-2 text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">Sections</div>
          {[...(props.lead ? [[props.lead.key, props.lead.title] as const] : []), ...SECTIONS.map(([k, t]) => [k, t] as const), ...(props.media?.sections ?? []).map((l) => [l.key, l.title] as const)].map(([k, title], i) => (
            <div key={k} className="flex items-center gap-2.5 px-2.5 py-1.5 text-sm text-muted-foreground/60"><span className="text-xs tabular-nums">{String(i + 1).padStart(2, "0")}</span>{title}</div>
          ))}
        </nav>
        <div className="min-w-0">
          {toolbar}
          {header}
          {placeholder}
          {(props.media?.sections ?? []).map((l) => <section key={l.key} className="border-t-8 border-muted/60 bg-card px-5 py-7 sm:px-8"><h3 className="mb-5 text-lg font-semibold tracking-tight">{l.title} <span className="text-sm font-normal text-muted-foreground">{l.sub}</span></h3>{l.body}</section>)}
        </div>
      </div>
    );
  }
  return <ProfileBody {...props} profile={profile} />;
}

function ProfileBody({ profile, toolbar, header, cardEngagement, scrollRoot, onOpenCreator, similar, own, media, groupTitle, lead, flat }: {
  profile: Profile;
  toolbar: ReactNode;
  header: ReactNode;
  /** The search card's figure, used when the posts alone can't give one. */
  cardEngagement: number | null;
  scrollRoot: RefObject<HTMLElement>;
  onOpenCreator: (p: Person) => void;
  /** The paid "more like this" search, run only when asked. */
  similar: ReactNode;
  own?: boolean;
  media?: MediaGroup;
  groupTitle?: string;
  lead?: LeadSection;
  flat?: { headerKey: string; headerTitle: string; /** "On this page" as a column on the left (Andrew 30 Nov: "put the menu back on the left side"; PM: the sheet and their Analytics page alike); else on the right. */ navLeft?: boolean };
}) {
  // The profile's sections (social), then the page's own (media), numbered as one list.
  const extra = media?.sections ?? [];
  const L = lead ? 1 : 0;
  const ALL: (readonly [string, string, string])[] = [...(lead ? [[lead.key, lead.title, lead.sub] as const] : []), ...SECTIONS, ...extra.map((l) => [l.key, l.title, l.sub] as const)];
  const sources = (["followers", "likers", "commenters"] as const).filter((k) => profile.audiences[k]);
  const [source, setSource] = useState<(typeof sources)[number] | undefined>(sources[0]);
  useEffect(() => setSource(sources[0]), [profile.handle]); // eslint-disable-line react-hooks/exhaustive-deps
  const aud = (source && profile.audiences[source]) || null;
  // A section key, or (flat) the header's key while the header is what's on screen.
  const [active, setActive] = useState<string>(flat ? flat.headerKey : ALL[0][0]);
  const refs = useRef<Partial<Record<SectionKey, HTMLElement | null>>>({});

  // Scroll-spy: the section whose heading last crossed the top third is "here".
  useEffect(() => {
    const root = flat ? null : scrollRoot.current;
    if (!flat && !root) return;
    const onScroll = () => {
      const top = root ? root.getBoundingClientRect().top + root.clientHeight * 0.3 : window.innerHeight * 0.3;
      let here: string = flat ? flat.headerKey : ALL[0][0];
      for (const [k] of ALL) {
        const el = refs.current[k];
        if (el && el.getBoundingClientRect().top <= top) here = k;
      }
      setActive(here);
    };
    onScroll();
    // Flat: the page, or whatever box it sits in (the Your Discovery sheet scrolls its own box), so listen to every scroll.
    if (!root) {
      document.addEventListener("scroll", onScroll, { passive: true, capture: true });
      return () => document.removeEventListener("scroll", onScroll, { capture: true });
    }
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => root.removeEventListener("scroll", onScroll);
  }, [scrollRoot, profile.handle, !!flat]); // eslint-disable-line react-hooks/exhaustive-deps
  const jump = (k: SectionKey) => refs.current[k]?.scrollIntoView({ behavior: "smooth", block: "start" });

  const s = profile.signals;
  const c = profile.content;
  const yt = profile.platform === "youtube";
  const last = ago(s.lastPostAt);
  // The index's own figure when it gave one, so the list, the filter and the profile agree.
  const engagement = cardEngagement ?? s.engagementRate;
  const cls = (aud?.credibilityClass || "").toLowerCase();
  const credLabel = cls === "high" ? "High" : cls === "normal" ? "Normal" : cls === "bad" || cls === "low" ? "Low" : "";
  const credTone = aud?.credibility == null ? undefined : aud.credibility >= 80 ? "good" : aud.credibility >= 60 ? "warn" : "bad";

  const section = (k: SectionKey, idx: number, body: ReactNode, side?: ReactNode) => {
    const i = idx + L;
    const [, title, sub] = ALL[i];
    if (flat) return (
      <section key={k} ref={(el) => { refs.current[k] = el; }} className="scroll-mt-6 border-t border-border py-8" data-testid={`profile-section-${k}`}>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <h2 className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <span className="text-xl font-semibold tracking-tight">{title}</span>
            <span className="text-sm text-muted-foreground">{sub}</span>
          </h2>
          {side}
        </div>
        {body}
      </section>
    );
    return (
      <section key={k} ref={(el) => { refs.current[k] = el; }} className="scroll-mt-16 border-b-8 border-muted/60 bg-card px-5 py-7 last:border-b-0 sm:px-8" data-testid={`profile-section-${k}`}>
        <h3 className="mb-5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-sm tabular-nums text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
          <span className="text-lg font-semibold tracking-tight">{title}</span>
          <span className="text-sm text-muted-foreground">{sub}</span>
        </h3>
        {body}
      </section>
    );
  };

  // Followers / Likers: a real two-way control with a solid selected state (no pill, no tint).
  const switchCtl = (label: boolean) => sources.length > 1 && (
    <div className="flex items-center gap-2.5 text-sm">
      {label && <span className="text-muted-foreground">Measured on</span>}
      <div className="inline-flex overflow-hidden rounded-lg border border-border" role="radiogroup" aria-label="Audience measured on">
        {sources.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={source === k} onClick={() => setSource(k)} className={`px-3 py-1.5 text-[13px] font-semibold capitalize [&+&]:border-l [&+&]:border-border ${source === k ? "bg-[#053877] text-white dark:bg-white dark:text-[#000741]" : "bg-card text-foreground/75 hover:text-foreground"}`} data-testid={`audience-source-${k}`}>{k}</button>
        ))}
      </div>
    </div>
  );
  const sourceSwitch = flat ? false : switchCtl(false);
  const side = flat ? switchCtl(true) || undefined : undefined;

  const typeBar = aud && [
    ["Real people", aud.types.real, "#15803d"],
    ["Mass followers", aud.types.massFollowers, "#d4a017"],
    ["Influencers", aud.types.influencers, "#3b82f6"],
    ["Suspicious", aud.types.suspicious, "#c2410c"],
  ].filter(([, v]) => v != null) as [string, number, string][];

  const maxPerMonth = Math.max(1, ...profile.postsPerMonth.map((m) => m.count));

  return (
    <div className={flat ? (flat.navLeft ? "lg:grid lg:grid-cols-[10.5rem_minmax(0,1fr)] lg:gap-10" : "xl:grid xl:grid-cols-[minmax(0,1fr)_10.5rem] xl:gap-12") : "min-h-full lg:grid lg:grid-cols-[14rem_minmax(0,1fr)]"}>
      {/* contents */}
      {!flat && <nav aria-label="Profile sections" className="sticky top-0 z-10 border-b border-border bg-background/95 backdrop-blur lg:h-[100dvh] lg:border-b-0 lg:border-r lg:bg-muted/30 lg:backdrop-blur-0">
        <div className="flex gap-1 overflow-x-auto px-3 py-2 [scrollbar-width:none] lg:flex-col lg:gap-0.5 lg:overflow-visible lg:px-4 lg:py-6 [&::-webkit-scrollbar]:hidden">
          <div className="hidden px-2 pb-2 text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground lg:block">{groupTitle ?? "Sections"}</div>
          {ALL.slice(0, SECTIONS.length + L).map(([k, title], i) => (
            <button key={k} type="button" onClick={() => jump(k)} className={`flex shrink-0 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors ${active === k ? "bg-[#053877]/[0.08] font-medium text-[#053877] dark:bg-white/10 dark:text-white" : "text-foreground/70 hover:text-foreground"}`} data-testid={`toc-${k}`}>
              <span className="text-xs tabular-nums opacity-70">{String(i + 1).padStart(2, "0")}</span>
              <span className="whitespace-nowrap">{title}</span>
            </button>
          ))}
          {sourceSwitch && (
            <div className="hidden px-2 pt-6 lg:block">
              <div className="pb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Audience measured on</div>
              {sourceSwitch}
            </div>
          )}
          {extra.length > 0 && (
            <>
              <div className="hidden px-2 pb-2 pt-6 text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground lg:block">{media!.title}</div>
              {extra.map((l, j) => {
                const i = SECTIONS.length + L + j;
                return (
                  <button key={l.key} type="button" onClick={() => jump(l.key)} className={`flex shrink-0 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors ${active === l.key ? "bg-[#053877]/[0.08] font-medium text-[#053877] dark:bg-white/10 dark:text-white" : "text-foreground/70 hover:text-foreground"}`} data-testid={`toc-${l.key}`}>
                    <span className="text-xs tabular-nums opacity-70">{String(i + 1).padStart(2, "0")}</span>
                    <span className="whitespace-nowrap">{l.title}</span>
                  </button>
                );
              })}
            </>
          )}
        </div>
      </nav>}

      <div className={flat ? "min-w-0" : "min-w-0 bg-muted/40"}>
        {toolbar}
        {header}
        {lead && section(lead.key, -1, lead.body)}
        {section("signals", 0, (() => {
          // Andrew, 23 Nov: "all cluttered". The four numbers a brand decides on, large, in one row;
          // everything else as a plain two-column list underneath. Only what the index sent is shown,
          // so a small channel gets a short, tidy section instead of a grid with holes in it.
          const tone = (t?: "good" | "warn" | "bad") => (t === "good" ? "text-emerald-600 dark:text-emerald-400" : t === "warn" ? "text-[#b36b00]" : t === "bad" ? "text-destructive" : "text-foreground");
          const fresh = !s.lastPostAt ? undefined : Date.now() - Date.parse(s.lastPostAt) < 30 * 86_400_000 ? "good" : "warn";
          const engBasis = cardEngagement != null ? "per follower" : /view/i.test(s.engagementBasis) ? "per view" : "per follower";
          const head = ([
            [`${yt ? "Subscribers" : "Followers"}`, profile.identity.followers != null ? compact(profile.identity.followers) : null, profile.identity.posts != null ? `${compact(profile.identity.posts)} ${yt ? "videos" : "posts"}` : "", undefined],
            ["Real reach", s.realReach != null ? compact(s.realReach) : null, s.realPct != null ? `${pctText(s.realPct)} are real people` : "", undefined],
            ["Audience credibility", s.credibility != null ? <>{s.credibility}<span className="text-base font-medium text-muted-foreground">/100</span></> : null, credLabel, s.credibility == null ? undefined : s.credibility >= 80 ? "good" : s.credibility >= 60 ? "warn" : "bad"],
            ["Engagement", engagement != null ? pctText(engagement, 2) : null, engBasis, engagement == null ? undefined : engagement >= 3 ? "good" : engagement >= 1 ? undefined : "warn"],
          ] as [string, ReactNode, string, "good" | "warn" | "bad" | undefined][]).filter(([, v]) => v != null);
          const daysAgo = last ? (last.value === "Today" ? "Today" : `${last.value} ago`) : null;
          const rows = ([
            ["Last post", daysAgo, fresh],
            ["Posts", s.postsPerWeek != null ? `${s.postsPerWeek} a week` : null],
            ["Followers, last 6 months", s.growth6m != null ? `${s.growth6m > 0 ? "+" : ""}${s.growth6m.toFixed(1)}%` : null],
            ["Likes on a typical post", profile.content?.likesMedian != null ? `${compact(profile.content.likesMedian)}${profile.content.commentsMedian != null ? ` · ${compact(profile.content.commentsMedian)} comments` : ""}` : null],
            ["Top audience country", s.topCountry ? `${s.topCountry.name} ${pctText(s.topCountry.pct)}` : null],
            ["Audience", s.femalePct != null ? `${100 - Math.round(s.femalePct)}% men · ${Math.round(s.femalePct)}% women` : null],
            ["Creator type", profile.identity.creatorType ? [profile.identity.creatorType, profile.identity.category].filter(Boolean).join(" · ") : null],
          ] as [string, string | null, ("good" | "warn")?][]).filter(([, v]) => v);
          return (
            <div className="flex flex-col gap-5" data-testid="signals">
              {head.length > 0 && (
                <div className="flex flex-wrap overflow-hidden rounded-2xl border border-border bg-card">
                  {head.map(([label, value, sub, t]) => (
                    <div key={label} className="min-w-0 basis-1/2 border-border px-4 py-4 sm:flex-1 sm:basis-0 sm:border-l sm:first:border-l-0 sm:px-5 [&:nth-child(n+3)]:border-t sm:[&:nth-child(n+3)]:border-t-0 [&:nth-child(2n)]:border-l">
                      <div className="text-xs font-medium text-muted-foreground">{label}</div>
                      <div className={`mt-1 text-[1.75rem] font-semibold leading-tight tabular-nums tracking-tight ${tone(t)}`}>{value}</div>
                      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
                    </div>
                  ))}
                </div>
              )}
              {rows.length > 0 && (
                <dl className="grid gap-x-10 md:grid-cols-2">
                  {rows.map(([label, value, t]) => (
                    <div key={label} className="flex items-baseline justify-between gap-4 border-b border-border py-2.5 text-sm">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className={`text-right font-semibold tabular-nums ${tone(t)}`}>{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          );
        })())}

        {section("quality", 1, aud ? (
          <div className="flex flex-col gap-8">
            {sourceSwitch && <div className="max-w-xs lg:hidden">{sourceSwitch}</div>}
            {(aud.credibility != null || (typeBar && typeBar.length > 0)) && (
              <div>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h4 className="font-medium">Audience credibility</h4>
                    <p className="text-sm text-muted-foreground">based on the {source ?? "followers"} the index could measure</p>
                  </div>
                  {aud.credibility != null && (
                    <div className="flex items-center gap-2 rounded-xl border border-border px-3 py-1.5">
                      <ShieldCheck className={`h-4 w-4 ${credTone === "good" ? "text-emerald-600" : credTone === "warn" ? "text-[#b54708]" : "text-destructive"}`} />
                      <span className="text-xl font-semibold tabular-nums">{aud.credibility}</span>
                      <span className="text-sm text-muted-foreground">/100</span>
                      {credLabel && <span className="border-l border-border pl-2 text-sm font-semibold">{credLabel}</span>}
                    </div>
                  )}
                </div>
                {typeBar && typeBar.length > 0 && (
                  <>
                    <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-muted">
                      {typeBar.map(([n, v, col]) => <span key={n} title={`${n} ${v}%`} style={{ width: `${v}%`, background: col }} />)}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                      {typeBar.map(([n, v, col]) => (
                        <span key={n} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: col }} /><span className="font-semibold tabular-nums">{pctText(v)}</span> {n}</span>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
            {aud.reachability.length > 0 && (
              <Block title="How many accounts their audience follows">
                <p className="-mt-2 mb-3 text-xs text-muted-foreground">Under 1,500 means a post has a fair chance of being seen in the feed.</p>
                <Bars items={aud.reachability} max={100} />
              </Block>
            )}
            {aud.interests.length > 0 && (
              <Block title="Audience interests">
                {/* Columns, not a grid: an interest with no brands under it takes only its own line, with no hole beside it. */}
                <div className="gap-x-10 md:columns-2">
                  {aud.interests.map((it, i) => {
                    const col = INTEREST_COLORS[i % INTEREST_COLORS.length];
                    return (
                      <div key={it.name} className="mb-5 break-inside-avoid">
                        <div className="flex items-baseline justify-between gap-3 border-b border-border pb-1.5">
                          <span className="inline-flex items-center gap-2 font-medium" style={{ color: col }}><span className="h-2 w-2 rounded-full" style={{ background: col }} />{it.name}</span>
                          <span className="font-semibold tabular-nums">{pctText(it.pct)}</span>
                        </div>
                        {it.brands.length > 0 && (
                          <ul className="mt-1.5 flex flex-col gap-1">
                            {it.brands.map((b) => (
                              <li key={b.name} className="grid grid-cols-[1fr_5rem_3rem] items-center gap-3 pl-4 text-sm">
                                <span className="truncate text-muted-foreground">› {b.name}</span>
                                <span className="h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, (b.pct / Math.max(1, it.pct)) * 100)}%`, background: col }} /></span>
                                <span className="text-right text-xs tabular-nums text-muted-foreground">{pctText(b.pct)}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
                <p className="mt-3 text-xs text-muted-foreground">Under each interest: brands that same audience follows.</p>
              </Block>
            )}
            {aud.notable.length > 0 && (
              <Block
                title={`Well-known accounts that follow ${own ? "you" : "them"}`}
                tip={`The biggest accounts among ${own ? "your" : "their"} followers: creators, brands and organisations with large audiences of their own.${aud.notableRatio != null ? ` About ${pctText(aud.notableRatio)} of ${own ? "your" : "their"} followers are accounts like these.` : ""} A good sign of influence in the space; read it with Real reach and Audience credibility, since a very high share can mean fewer everyday fans.`}
              >
                <div className="flex flex-wrap gap-3">
                  {aud.notable.slice(0, 10).map((p) => (
                    <a key={p.handle} href={p.url || brandUrl(profile.platform, p.handle)} target="_blank" rel="noreferrer" className="flex w-40 items-center gap-2 rounded-xl border border-border p-2 hover:border-[#053877]/40">
                      <Face p={p} size={32} />
                      <span className="min-w-0 text-xs"><span className="block truncate font-semibold">{p.name}</span><span className="block text-muted-foreground">{compact(p.followers)}</span></span>
                    </a>
                  ))}
                </div>
              </Block>
            )}
          </div>
        ) : <p className="text-sm text-muted-foreground">The index couldn't measure this audience.</p>, side)}

        {section("growth", 2, (
          <div className="flex flex-col gap-8">
            <TileGrid>
              <Tile label={yt ? "Subscribers" : "Followers"} value={compact(profile.identity.followers)} />
              {profile.identity.following != null && <Tile label="Following" value={compact(profile.identity.following)} />}
              <Tile label={yt ? "Videos" : "Posts"} value={compact(profile.identity.posts)} />
              {profile.identity.totalViews != null && <Tile label="Lifetime views" value={compact(profile.identity.totalViews)} />}
              {profile.identity.since && <Tile label="On the platform since" value={new Date(profile.identity.since).getFullYear()} />}
            </TileGrid>
            <Block title="Follower change, by checkpoint">
              {profile.growth.length < 2 ? <p className="text-sm text-muted-foreground">Not enough history yet.</p> : (
                <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${profile.growth.length}, minmax(0,1fr))` }}>
                  {profile.growth.map((g) => {
                    const max = Math.max(1, ...profile.growth.map((x) => Math.abs(x.pct)));
                    return (
                      <div key={g.monthsAgo} className="flex flex-col items-center gap-1.5">
                        <div className="relative flex h-24 w-full items-center justify-center">
                          <span className="absolute left-0 right-0 top-1/2 h-px bg-border" />
                          <span className="absolute w-8 rounded-sm" style={{ background: NAVY, height: `${(Math.abs(g.pct) / max) * 48}px`, ...(g.pct >= 0 ? { bottom: "50%" } : { top: "50%" }) }} />
                        </div>
                        <span className="text-sm font-semibold tabular-nums">{g.pct > 0 ? "+" : ""}{g.pct.toFixed(1)}%</span>
                        <span className="text-xs text-muted-foreground">{g.monthsAgo} months ago</span>
                      </div>
                    );
                  })}
                </div>
              )}
              <p className="mt-3 text-xs text-muted-foreground">Figures as the index reports them for each checkpoint.</p>
            </Block>
            {profile.postsPerMonth.length > 0 && (
              <Block title="Uploads a month">
                <div className="flex h-32 items-end gap-2">
                  {profile.postsPerMonth.map((m) => (
                    <div key={m.key} className="flex flex-1 flex-col items-center gap-1">
                      <span className="text-xs tabular-nums text-muted-foreground">{m.count}</span>
                      <span className="w-full max-w-10 rounded-t" style={{ height: `${(m.count / maxPerMonth) * 88}px`, background: GOLD }} />
                      <span className="text-[11px] capitalize text-muted-foreground">{m.label}</span>
                    </div>
                  ))}
                </div>
              </Block>
            )}
          </div>
        ))}

        {section("posts", 3, profile.posts.length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {profile.posts.map((p) => (
              <a key={p.url || p.date} href={p.url} target="_blank" rel="noreferrer" className="group flex flex-col overflow-hidden rounded-2xl border border-border hover:border-[#053877]/40">
                <div className="relative aspect-video bg-muted">
                  <div className="absolute inset-0 flex items-center justify-center text-muted-foreground/40">{yt ? <BrandMark brand="youtube" className="h-8 w-8" /> : p.kind === "reel" ? <Film className="h-8 w-8" /> : <ImageIcon className="h-8 w-8" />}</div>
                  {p.thumb ? <Img src={p.thumb} className="absolute inset-0 h-full w-full object-cover" /> : p.video ? <Frame src={p.video} /> : null}
                  <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold capitalize text-white">{p.kind}</span>
                </div>
                <div className="flex flex-1 flex-col gap-2 p-3">
                  <span className="text-xs text-muted-foreground">{shortDate(p.date)}</span>
                  <p className="line-clamp-3 text-sm">{p.text || "No caption"}</p>
                  <div className="mt-auto flex flex-wrap gap-3 pt-1 text-xs tabular-nums text-muted-foreground">
                    {p.views != null && <span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" />{compact(p.views)}</span>}
                    {p.likes != null && <span className="inline-flex items-center gap-1"><Heart className="h-3.5 w-3.5" />{compact(p.likes)}</span>}
                    {p.comments != null && <span className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" />{compact(p.comments)}</span>}
                    <ExternalLink className="ml-auto h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
                  </div>
                </div>
              </a>
            ))}
          </div>
        ) : <p className="text-sm text-muted-foreground">No recent posts came back for this account.</p>)}

        {section("content", 4, (
          <div className="flex flex-col gap-8">
            <TileGrid>
              {yt ? (
                <>
                  <Tile label="Shorts" value={pctText(c.shortsPct)} sub="of recent uploads" />
                  <Tile label="Avg views · long" value={compact(c.avgViewsLong)} sub={c.medianViewsLong != null ? `median ${compact(c.medianViewsLong)}` : undefined} />
                  <Tile label="Avg views · shorts" value={compact(c.avgViewsShorts)} />
                  <Tile label="Engagement · long" value={pctText(c.engagementLong, 2)} />
                  <Tile label="Engagement · shorts" value={pctText(c.engagementShorts, 2)} />
                  <Tile label="Last long video" value={shortDate(c.lastLongVideo) || "–"} />
                  <Tile label="Last short" value={shortDate(c.lastShort) || "–"} />
                </>
              ) : (
                <>
                  <Tile label="Reels" value={pctText(c.reelsPct)} sub="of the last 12 posts" />
                  <Tile label="Median likes" value={compact(c.likesMedian)} />
                  <Tile label="Median comments" value={compact(c.commentsMedian)} />
                  <Tile label="Reel views · median" value={compact(c.reelsMedianViews)} sub={c.reelsAvgViews != null ? `average ${compact(c.reelsAvgViews)}` : undefined} />
                </>
              )}
              <Tile label="Affiliate links" value={c.promotesAffiliates == null ? "–" : c.promotesAffiliates ? "Yes" : "No"} />
              {c.hasMerch != null && <Tile label="Sells merch" value={c.hasMerch ? "Yes" : "No"} />}
            </TileGrid>
            {c.hashtags.length > 0 && (
              <Block title="Hashtags they use">
                <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-foreground/80">
                  {c.hashtags.map((h) => <span key={h.name}>#{h.name.replace(/^#/, "")}{h.count > 1 && <span className="ml-1 text-muted-foreground">×{h.count}</span>}</span>)}
                </p>
              </Block>
            )}
            {c.categories.length + c.niches.length > 0 && <Block title="Topics and niches"><Chips items={[...c.categories, ...c.niches]} /></Block>}
            {c.keywords.length > 0 && <Block title="Keywords"><Chips items={c.keywords} /></Block>}
          </div>
        ))}

        {section("demographics", 5, aud ? (
          <div className="grid gap-8 md:grid-cols-2">
            {sourceSwitch && <div className="max-w-xs md:col-span-2 lg:hidden">{sourceSwitch}</div>}
            {aud.femalePct != null && (
              <Block title="Gender" className="md:col-span-2">
                <div className="flex h-3 overflow-hidden rounded-full">
                  <span style={{ width: `${aud.femalePct}%`, background: GOLD }} />
                  <span style={{ width: `${aud.malePct ?? 100 - aud.femalePct}%`, background: NAVY }} />
                </div>
                <div className="mt-2 flex justify-between text-sm"><span><b>{pctText(aud.femalePct)}</b> women</span><span><b>{pctText(aud.malePct ?? 100 - aud.femalePct)}</b> men</span></div>
              </Block>
            )}
            <Block title="Age"><Bars items={aud.ages} /></Block>
            {aud.genderPerAge.length > 0 && (
              <Block title="Age by gender">
                <ul className="flex flex-col gap-2">
                  {aud.genderPerAge.map((g) => {
                    const max = Math.max(1, ...aud.genderPerAge.map((x) => x.male + x.female));
                    return (
                      <li key={g.name} className="grid grid-cols-[3.5rem_1fr_5.5rem] items-center gap-3 text-sm">
                        <span>{g.name}</span>
                        <span className="flex h-2 overflow-hidden rounded-full bg-muted">
                          <span style={{ width: `${(g.female / max) * 100}%`, background: GOLD }} />
                          <span style={{ width: `${(g.male / max) * 100}%`, background: NAVY }} />
                        </span>
                        <span className="text-right text-xs tabular-nums text-muted-foreground">{pctText(g.female)} · {pctText(g.male)}</span>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">Women first, then men.</p>
              </Block>
            )}
            {aud.ethnicities.length > 0 && <Block title="Ethnicity"><Bars items={aud.ethnicities} /></Block>}
          </div>
        ) : <p className="text-sm text-muted-foreground">Not measured.</p>, side)}

        {section("geo", 6, aud ? (
          <div className="grid gap-8 md:grid-cols-2">
            <Block title="Countries"><Bars items={aud.countries} /></Block>
            {aud.states.length > 0 && <Block title="States"><Bars items={aud.states} /></Block>}
            {aud.cities.length > 0 && <Block title="Cities"><Bars items={aud.cities} /></Block>}
            <Block title="Languages"><Bars items={aud.languages} /></Block>
          </div>
        ) : <p className="text-sm text-muted-foreground">Not measured.</p>, side)}

        {section("brands", 7, (
          <div className="flex flex-col gap-8">
            {profile.brands.pastSponsors.length === 0 && profile.brands.mentioned.length === 0 ? (
              <p className="text-sm">No paid partnerships found in recent posts. A fresh face for your brand.</p>
            ) : null}
            {profile.brands.pastSponsors.length > 0 && (
              <Block title={`Paid partnerships · ${profile.brands.pastSponsors.length} brand${profile.brands.pastSponsors.length === 1 ? "" : "s"}`}>
                <div className="overflow-hidden rounded-xl border border-border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                      <tr><th className="px-3 py-2 font-medium">Brand</th><th className="px-3 py-2 text-right font-medium">Posts</th><th className="hidden px-3 py-2 font-medium sm:table-cell">First seen</th><th className="px-3 py-2 font-medium">Last seen</th></tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {profile.brands.pastSponsors.map((b) => (
                        <tr key={b.handle}>
                          <td className="px-3 py-2"><a href={brandUrl(profile.platform, b.handle)} target="_blank" rel="noreferrer" className="font-medium text-[#053877] hover:underline dark:text-[#8fb5e8]">@{b.handle}</a></td>
                          <td className="px-3 py-2 text-right tabular-nums">{b.posts ?? "–"}</td>
                          <td className="hidden px-3 py-2 text-muted-foreground sm:table-cell">{shortDate(b.firstSeen)}</td>
                          <td className="px-3 py-2 text-muted-foreground">{shortDate(b.lastSeen)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Block>
            )}
            {profile.brands.sponsoredPosts.length > 0 && (
              <Block title="Recent sponsored posts">
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {profile.brands.sponsoredPosts.map((p) => (
                    <a key={p.url} href={p.url} target="_blank" rel="noreferrer" className="flex gap-3 rounded-xl border border-border p-2.5 hover:border-[#053877]/40">
                      <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-muted"><Img src={p.thumb} className="h-full w-full object-cover" /></div>
                      <div className="min-w-0 text-xs">
                        <div className="text-muted-foreground">{shortDate(p.date)}</div>
                        <p className="mt-0.5 line-clamp-3">{p.text || "Sponsored post"}</p>
                      </div>
                    </a>
                  ))}
                </div>
              </Block>
            )}
            {profile.brands.mentioned.length > 0 && <Block title="Brands they mention"><Chips items={profile.brands.mentioned.map((b) => `@${b}`)} href={(b) => brandUrl(profile.platform, b.slice(1))} /></Block>}
            {profile.brands.collaborators.length > 0 && <Block title="Accounts they tag"><Chips items={profile.brands.collaborators.map((b) => `@${b}`)} href={(b) => brandUrl(profile.platform, b.slice(1))} /></Block>}
            {aud && aud.brandAffinity.length > 0 && <Block title="Brands their audience follows"><Bars items={aud.brandAffinity.slice(0, 10)} color={GOLD} /></Block>}
          </div>
        ))}

        {section("lookalikes", 8, (
          <div className="flex flex-col gap-6">
            {aud && aud.lookalikes.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {aud.lookalikes.map((p) => (
                  <button key={p.handle} type="button" onClick={() => onOpenCreator(p)} className="flex items-center gap-3 rounded-2xl border border-border p-3 text-left hover:border-[#053877]/40 hover:shadow-sm" data-testid={`lookalike-${p.handle}`}>
                    <Face p={p} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{p.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">@{p.handle}</span>
                    </span>
                    <span className="text-sm font-semibold tabular-nums">{compact(p.followers)}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No lookalikes measured for this audience.</p>
            )}
            {similar}
          </div>
        ))}
        {extra.map((l, j) => section(l.key, SECTIONS.length + j, l.body))}

        <p className={flat ? "border-t border-border pb-8 pt-4 text-xs text-muted-foreground" : "px-5 pb-8 text-[11px] text-muted-foreground sm:px-8"}>Updated {shortDate(profile.fetchedAt)}. Estimates from public data.</p>
      </div>
      {/* On this page: wide screens only, plain text that follows you down. No box, no scroll of its own. */}
      {flat && (
        <nav aria-label="On this page" className={flat.navLeft ? "hidden lg:order-first lg:block" : "hidden xl:block"}>
          <div className="sticky top-6 border-l border-border pl-4">
            <div className="pb-2 text-xs font-semibold text-muted-foreground">On this page</div>
            {[[flat.headerKey, flat.headerTitle] as const, ...ALL.map(([k, t]) => [k, t] as const)].map(([k, title]) => (
              <button key={k} type="button" onClick={() => (k === flat.headerKey ? document.querySelector(`[data-testid="${flat.headerKey}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" }) : jump(k))} className={`-ml-[17px] block w-[calc(100%+17px)] border-l-2 py-1 pl-[15px] text-left text-[13px] leading-snug ${active === k ? "border-[#053877] font-semibold text-foreground dark:border-white" : "border-transparent text-muted-foreground hover:text-foreground"}`} data-testid={`toc-${k}`}>
                {title}
              </button>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}

export type { Person as ProfilePerson };
