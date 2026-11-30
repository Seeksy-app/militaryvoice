import { useState } from "react";
import { ArrowUpRight, DollarSign, Headphones } from "lucide-react";
import { platformLabel } from "@/components/SocialIcons";
import { BrandMark, type Brand } from "@/components/BrandMark";
import type { SocialPlatform } from "@shared/schema";
import { worthFor, isWorthPlatform, podcastWorthFor, USUAL_MINIMUM, type Confidence, type Deliverable, type Views, type WorthInput } from "@/lib/worth";

const money = (n: number) => `$${Math.round(n).toLocaleString()}`;
const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K` : String(n));
const link = "text-[#053877] hover:underline dark:text-[#8ab4f8]";

/** How sure the source is: a solid dot and the word, in the confidence's own colour, no tint. */
const CONF: Record<Confidence, { dot: string; ink: string }> = {
  High: { dot: "bg-[#12805c] dark:bg-[#47cd89]", ink: "text-[#067647] dark:text-[#75e0a7]" },
  Medium: { dot: "bg-[#b54708] dark:bg-[#fdb022]", ink: "text-[#b54708] dark:text-[#fdb022]" },
  Low: { dot: "bg-[#98a2b3] dark:bg-white/50", ink: "text-[#475467] dark:text-white/70" },
};

/** One price, with its receipt under it: the sum, the source and how sure the source is. */
function Rate({ d, testid, unit }: { d: Deliverable; testid: string; unit: string }) {
  const c = CONF[d.confidence];
  // Rounds to $0: say why instead of a $0 price, and keep the receipt (Andrew, 30 Nov). Never a floor or a made-up rate.
  const early = Math.round(d.mid) < 1;
  return (
    <div className="flex flex-col rounded-2xl border border-border bg-card p-4" data-testid={testid}>
      <div>
        <p className="text-[15px] font-semibold">{d.label}</p>
        <p className="text-[13px] text-muted-foreground">{d.hint}</p>
      </div>
      {early ? (
        <p className="mt-2 text-[15px] font-semibold leading-snug text-foreground [text-wrap:pretty]" data-testid={`${testid}-early`}>Too early to price: about 250 {unit} gets you a first rate</p>
      ) : (
        <>
          <p className="mt-2 text-[32px] font-bold leading-none tabular-nums text-emerald-700 dark:text-emerald-400">{money(d.mid)}</p>
          <p className="mt-1.5 text-[13px] text-muted-foreground">
            {d.low != null && d.high != null ? <>Range <b className="font-semibold tabular-nums text-foreground">{money(d.low)}–{money(d.high)}</b></> : "No published range yet"}
          </p>
        </>
      )}
      {/* The receipt takes the slack, so label, price and range sit at one height across a row. */}
      <div className="mt-3.5 flex-1 border-t border-border pt-3" data-testid={`${testid}-receipt`}>
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">How we got this</p>
        <p className="mt-1 text-[13.5px] font-medium tabular-nums text-foreground">{d.math}</p>
        <p className="mt-1 text-[12.5px] leading-snug">
          {d.source.href ? <a href={d.source.href} target="_blank" rel="noreferrer" className={link}>{d.source.name}<ArrowUpRight className="-mt-0.5 ml-0.5 inline h-3.5 w-3.5" /></a> : <span className="text-muted-foreground">{d.source.name}</span>}
        </p>
        <p className={`mt-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold ${c.ink}`}><span className={`h-2 w-2 shrink-0 rounded-full ${c.dot}`} />{d.confidence} confidence</p>
      </div>
    </div>
  );
}

// Tabs you can't miss (Andrew, 30 Nov): a real brand mark in colour on its white tile, the picked one solid navy. No tint, no pills.
const tabCls = (on: boolean) => `inline-flex h-12 min-w-0 items-center gap-2.5 rounded-xl border-[1.5px] pl-2 pr-4 text-[15px] font-semibold transition-colors ${on ? "border-[#053877] bg-[#053877] text-white dark:border-white dark:bg-white dark:text-[#04102b]" : "border-border bg-card text-foreground hover:border-[#053877]/50"}`;
const tile = "h-8 w-8 rounded-lg";
// Instagram, YouTube, X, then any other account, and the podcast last (Andrew, 30 Nov).
const ORDER = ["instagram", "youtube", "x", "tiktok", "facebook", "linkedin"];

/** Plain facts on one line, dot-separated: the tier is words, not a pill. */
function Facts({ items }: { items: React.ReactNode[] }) {
  return (
    <p className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      {items.map((f, i) => <span key={i} className="inline-flex items-center gap-2">{i > 0 && <span className="text-muted-foreground/60" aria-hidden>·</span>}<span className={i === 0 ? "font-semibold" : ""}>{f}</span></span>)}
    </p>
  );
}
const viewFact = (v: Views) => <><b className="tabular-nums">{v.value.toLocaleString()}</b> <span className="text-muted-foreground">{v.estimated ? `${v.label}, estimated` : v.average ? `average ${v.label}` : `typical ${v.label}`}</span></>;

/**
 * Know your worth: what to ask a brand for one sponsored post or read, a tab per connected account and the podcast
 * first. Each price is typical views × a published rate per 1,000 views, with its receipt (lib/worth.ts).
 */
export function KnowYourWorth({ accounts, podcast }: { accounts: (WorthInput & { handle?: string })[]; podcast?: { name: string; perEpisode: number } | null }) {
  const list = accounts.filter((a) => isWorthPlatform(a.platform) && a.followers > 0).sort((a, b) => ORDER.indexOf(a.platform) - ORDER.indexOf(b.platform) || b.followers - a.followers);
  const pw = podcast ? podcastWorthFor(podcast.perEpisode) : null;
  // The first tab is the one that's open; the podcast's tab comes last.
  const [pick, setPick] = useState(list.length ? 0 : -1);
  if (!list.length && !pw) return null;
  const onPod = pick === -1 && !!pw;
  const a = list[Math.min(Math.max(0, pick), list.length - 1)];
  const w = onPod || !a ? null : worthFor(a);
  if (!onPod && !w) return null;
  const items = onPod ? pw!.deliverables : w!.deliverables;
  const tab = onPod ? "podcast" : w!.platform;
  const yt = w?.platform === "youtube";
  const unit = yt ? "subscribers" : "followers";
  const facts: React.ReactNode[] = onPod
    ? [podcast!.name, <><b className="tabular-nums">{Math.round(pw!.perEpisode).toLocaleString()}</b> <span className="text-muted-foreground">downloads a typical episode</span></>]
    : [...(a.handle ? [`@${a.handle.replace(/^@/, "")}`] : []), w!.tier, <><b className="tabular-nums">{compact(a.followers)}</b> <span className="text-muted-foreground">{unit}</span></>, ...w!.views.map(viewFact)];
  const est = w?.views.filter((v) => v.estimated) ?? [];
  // What the 250 counts in a "Too early to price" card: downloads an episode, views a video, a Short, a Reel or a post.
  const unitFor = (key: string) => onPod ? "downloads an episode" : (key === "short" ? w!.views[1] ?? w!.views[0] : w!.views[0]).label.replace(/^Reel views$/, "views a Reel");
  return (
    <section className="scroll-mt-6 border-t border-border py-8" data-testid="know-your-worth">
      <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight"><DollarSign className="h-5 w-5 text-emerald-600" /> Know your worth</h2>
        <span className="text-sm text-muted-foreground">what to ask a brand for one sponsored {onPod ? "read" : "post"}</span>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" role="tablist">
        {list.map((x, i) => (
          <button key={`${x.platform}-${i}`} type="button" role="tab" aria-selected={!onPod && i === pick} onClick={() => setPick(i)} className={tabCls(!onPod && i === pick)} data-testid={`worth-tab-${x.platform}`}>
            <BrandMark brand={x.platform as Brand} tile className="h-[18px] w-[18px]" tileClassName={tile} title="" /> {platformLabel(x.platform as SocialPlatform)}
          </button>
        ))}
        {pw && (
          <button type="button" role="tab" aria-selected={onPod} onClick={() => setPick(-1)} className={tabCls(onPod)} data-testid="worth-tab-podcast">
            <span className={`inline-flex shrink-0 items-center justify-center border border-black/10 bg-white ${tile}`} aria-hidden><Headphones className="h-[18px] w-[18px] text-[#053877]" /></span> Podcast
          </button>
        )}
      </div>

      <Facts items={facts} />
      {est.length > 0 && (
        <p className="-mt-2 mb-4 text-[13px] text-muted-foreground" data-testid="worth-estimated">
          {est.map((v, i) => (
            <span key={v.label}>{i > 0 && "; "}<b className="font-semibold text-foreground">Estimated {v.label.replace(/ an? (video|post|Short)$/, " a $1")}:</b> {v.note} (<a href={v.source?.href} target="_blank" rel="noreferrer" className={link}>{v.source?.name.split(",")[0]}</a>)</span>
          ))}. Your own views replace {est.length > 1 ? "these" : "this"} as soon as we have them.
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        {items.map((d) => <Rate key={d.key} d={d} testid={`worth-${tab}-${d.key}`} unit={unitFor(d.key)} />)}
      </div>

      {!onPod && (
        <p className="mt-4 border-l-2 border-[#053877] pl-3 text-sm dark:border-[#8ab4f8]" data-testid="worth-minimum">
          <b className="font-semibold">Usual minimum:</b> brands usually pay at least <b className="font-semibold tabular-nums">${USUAL_MINIMUM.low}–${USUAL_MINIMUM.high}</b> a post (<a href={USUAL_MINIMUM.source.href} target="_blank" rel="noreferrer" className={link}>{USUAL_MINIMUM.source.name}</a>, {USUAL_MINIMUM.deals}).
        </p>
      )}
      <p className="mt-4 max-w-3xl text-[13px] text-muted-foreground">
        Each price is your typical {onPod ? "downloads" : "views"} times what brands paid per 1,000 in published studies of real deals. Packages, usage rights and exclusivity change it. A starting point for the conversation, not a quote.
      </p>
    </section>
  );
}
