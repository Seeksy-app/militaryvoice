/**
 * Know your worth: what to ask a brand for one sponsored piece, per platform and per kind of post. A starting point
 * for a conversation, not a quote.
 *
 * Andrew, 29 Nov 2026: "an evidence-based calculation that we can show someone and prove to them how we got their
 * value". Every price is
 *
 *   typical views per post × a published cost per 1,000 views ÷ 1,000 × a format multiplier
 *
 * and carries its receipt: the sum, the source and how sure the source is. The rates come from studies of real paid
 * deals where they exist (PM's rate-benchmarks-29nov research). Typical views are the creator's own medians from the
 * index. Only when a platform gives no views do we estimate them from followers with a published reach rate, and the
 * receipt says "estimated". Low and high come from the published ranges. There is no floor and no niche premium: no
 * study measures a military or veteran premium.
 */

export type WorthPlatform = "instagram" | "tiktok" | "youtube" | "facebook" | "x" | "linkedin";
export type Confidence = "High" | "Medium" | "Low";
export interface Source { name: string; href?: string }

export interface WorthInput {
  platform: string;
  followers: number;
  /** Median views of their Reels (Instagram), long-form videos (YouTube) or videos (TikTok). */
  medianViews?: number | null;
  /** Median views of their YouTube Shorts (the index rarely has one). */
  shortsViews?: number | null;
  /** Average views of their YouTube Shorts: used, and labelled "average", when there is no median. */
  shortsAvgViews?: number | null;
}

export interface Deliverable {
  key: string; label: string; hint: string;
  mid: number;
  /** From the published range; null when no range is published. */
  low: number | null; high: number | null;
  /** The receipt: "781 views × $51 per 1,000 = $40". */
  math: string;
  source: Source;
  confidence: Confidence;
}
export interface Views { value: number; label: string; estimated: boolean; /** An average, not a median (Shorts). */ average?: boolean; note?: string; source?: Source }
export interface Worth { platform: WorthPlatform; followers: number; tier: string; views: Views[]; deliverables: Deliverable[] }

/** Brands rarely pay small creators less than this a post: OpenSponsorship's median paid deliverable, nano and micro. */
export const USUAL_MINIMUM = { low: 134, high: 150, source: { name: "OpenSponsorship", href: "https://opensponsorship.com/blog/nano-micro-mega-influencer-pricing-data" } as Source, deals: "1,527 paid deals" };

const SRC = {
  agentio: { name: "Agentio, 10,000+ paid integrations, Jan 2026", href: "https://static.agentio.com/blog/2026-YouTube-Creator-Marketing-Playbook.pdf" },
  aspire: { name: "Aspire, survey of 1,200 creators, Jun 2026", href: "https://www.aspire.io/blog/how-much-do-youtube-influencers-charge-for-sponsored-videos" },
  oneOf10: { name: "1of10 rate guide, Aug 2026: a Short is 0.35 × the integration rate", href: "https://www.1of10.com/blog/youtube-sponsorship-rates/" },
  openSp: { name: "OpenSponsorship, 1,527 paid deals, Jul 2026", href: "https://opensponsorship.com/blog/nano-micro-mega-influencer-pricing-data" },
  later: { name: "Later 2026 pricing guide, format ratios", href: "https://later.com/blog/influencer-pricing-benchmarks-the-complete-2026-guide/" },
  modash: { name: "Modash $7–$25 and Later $77 per 1,000. Sources disagree", href: "https://modash.io/blog/influencer-marketing-cpm" },
  izea: { name: "IZEA 2022 post prices: Facebook about half of Instagram. No current source" },
  collabstr: { name: "Collabstr 2026: X pays about 0.4 × Instagram. No per-view source", href: "https://www.netinfluencer.com/collabstr-report-tiktok-campaigns-plummet-as-brands-pivot-to-ugc/" },
  favikon: { name: "Favikon B2B guide, 135 paid deals, Jul 2026", href: "https://www.favikon.com/blog/the-complete-b2b-influencer-pricing-guide-2026-benchmarks-geography-industry-format" },
  socialinsider: { name: "Socialinsider, 9.8M Reels, 2026", href: "https://socialinsider.io/blog/instagram-reels-statistics/" },
  openSpViews: { name: "OpenSponsorship, views per follower on 1,527 paid posts", href: "https://opensponsorship.com/blog/nano-micro-mega-influencer-pricing-data" },
  libsyn: { name: "Libsyn Ads, actual sales and 2026 rate card", href: "https://advertising.libsyn.com/podcast-advertising-ultimate-guide" },
  libsyn30: { name: "Libsyn Ads 2026 rate card, 30-second reads", href: "https://advertising.libsyn.com/podcast-advertising-ultimate-guide" },
  postRoll: { name: "No published post-roll rate. We use the low end of 30-second reads (Libsyn Ads)", href: "https://advertising.libsyn.com/podcast-advertising-ultimate-guide" },
} satisfies Record<string, Source>;

const n = (v: number) => Math.round(v).toLocaleString();
const $ = (v: number) => `$${Math.round(v).toLocaleString()}`;
const r = (v: number) => Math.round(v);
const pct = (v: number) => `${(v * 100).toFixed(1).replace(/\.0$/, "")}%`;

export function tierOf(followers: number): string {
  return followers < 10_000 ? "Nano creator" : followers < 100_000 ? "Micro creator" : followers < 500_000 ? "Mid-tier creator" : followers < 1_000_000 ? "Macro creator" : "Mega creator";
}

export function isWorthPlatform(p: string): p is WorthPlatform {
  return ["instagram", "tiktok", "youtube", "facebook", "x", "linkedin"].includes(p);
}

/** Instagram Reel reach by account size (Socialinsider, organic Reels, 2026). */
function reelReach(f: number): [number, string] {
  return f < 5_000 ? [0.0978, "1–5K"] : f < 10_000 ? [0.0755, "5–10K"] : f < 50_000 ? [0.071, "10–50K"] : f < 100_000 ? [0.056, "50–100K"] : [0.05, "100K and up"];
}
/** Median views per follower on paid posts, by size (OpenSponsorship, all platforms). */
function paidReach(f: number): [number, string] {
  return f < 10_000 ? [0.199, "under 10K"] : f < 50_000 ? [0.046, "10–50K"] : f < 250_000 ? [0.02, "50–250K"] : f < 1_000_000 ? [0.015, "250K–1M"] : [0.011, "1M and up"];
}

/** The creator's own median views; else their average, labelled so; else an estimate from followers that says where it came from. */
function viewsOf(measured: number | null | undefined, followers: number, label: string, how: "reel" | "paid", avg?: number | null): Views {
  if (measured != null && measured > 0) return { value: r(measured), label, estimated: false };
  if (avg != null && avg > 0) return { value: r(avg), label, estimated: false, average: true };
  const [rate, band] = how === "reel" ? reelReach(followers) : paidReach(followers);
  return {
    value: Math.max(1, r(followers * rate)), label, estimated: true,
    note: how === "reel" ? `${pct(rate)} of followers, the usual Reel reach for accounts of ${band}` : `${pct(rate)} of followers, the usual views on a paid post for accounts of ${band}`,
    source: how === "reel" ? SRC.socialinsider : SRC.openSpViews,
  };
}

const item = (key: string, label: string, hint: string, mid: number, low: number | null, high: number | null, math: string, source: Source, confidence: Confidence): Deliverable =>
  ({ key, label, hint, mid: r(mid), low: low == null ? null : r(low), high: high == null ? null : r(high), math, source, confidence });

/** Instagram's small-creator rate: the deal median, $130 per 1,000 views ($119–$140). Facebook and X are priced off it. */
const IG = { mid: 130, low: 119, high: 140 };

export function worthFor(i: WorthInput): Worth | null {
  if (!isWorthPlatform(i.platform) || !(i.followers > 0)) return null;
  const f = i.followers;
  const base = { platform: i.platform, followers: f, tier: tierOf(f) };
  switch (i.platform) {
    case "instagram": {
      const v = viewsOf(i.medianViews, f, "Reel views", "reel");
      const reel = (v.value * IG.mid) / 1000, lo = (v.value * IG.low) / 1000, hi = (v.value * IG.high) / 1000;
      return { ...base, views: [v], deliverables: [
        item("reel", "Reel", "A sponsored Reel", reel, lo, hi, `${n(v.value)} views × $${IG.mid} per 1,000 = ${$(reel)}`, SRC.openSp, "High"),
        item("post", "Feed post", "A photo or carousel", reel / 1.25, lo / 1.25, hi / 1.25, `Reel ${$(reel)} ÷ 1.25 = ${$(reel / 1.25)}`, SRC.later, "Low"),
        item("story", "Story", "A Story frame, 24 hours", reel / 2.5, lo / 2.5, hi / 2.5, `Feed post ${$(reel / 1.25)} × 0.5 = ${$(reel / 2.5)}`, SRC.later, "Low"),
      ] };
    }
    case "youtube": {
      const v = viewsOf(i.medianViews, f, "views a video", "paid");
      const s = viewsOf(i.shortsViews, f, "views a Short", "paid", i.shortsAvgViews);
      // Agentio prices by the channel's views: $51 under 50k, $28 for 50–300k, $22 above. Its tiers are the range.
      const cpm = v.value < 50_000 ? 51 : v.value < 300_000 ? 28 : 22;
      const integ = (v.value * cpm) / 1000, lo = (v.value * 22) / 1000, hi = (v.value * 51) / 1000;
      const sRate = cpm * 0.35, short = (s.value * sRate) / 1000;
      return { ...base, views: [v, s], deliverables: [
        item("integration", "Integration", "A 60–90 second read in a video", integ, lo, hi, `${n(v.value)} views × $${cpm} per 1,000 = ${$(integ)}`, SRC.agentio, "High"),
        item("dedicated", "Dedicated video", "A whole video about the brand", integ * 1.7, lo * 1.67, hi * 2, `Integration ${$(integ)} × 1.7 = ${$(integ * 1.7)}`, SRC.aspire, "Medium"),
        item("short", "Short", "A sponsored Short", short, (s.value * cpm * 0.25) / 1000, (s.value * cpm * 0.5) / 1000, `${n(s.value)} ${s.average ? "average " : ""}Short views × $${sRate.toFixed(sRate < 10 ? 2 : 0).replace(/\.00$/, "")} per 1,000 = ${$(short)}`, SRC.oneOf10, "Low"),
      ] };
    }
    case "tiktok": {
      const v = viewsOf(i.medianViews, f, "views a video", "paid");
      const mid = (v.value * 25) / 1000;
      return { ...base, views: [v], deliverables: [
        item("video", "Video", "A sponsored TikTok", mid, (v.value * 7) / 1000, (v.value * 77) / 1000, `${n(v.value)} views × $25 per 1,000 = ${$(mid)}`, SRC.modash, "Low"),
      ] };
    }
    case "facebook": {
      const v = viewsOf(i.medianViews, f, "views a post", "paid");
      const c = IG.mid * 0.5, reel = (v.value * c) / 1000, lo = (v.value * IG.low * 0.5) / 1000, hi = (v.value * IG.high * 0.5) / 1000;
      return { ...base, views: [v], deliverables: [
        item("reel", "Reel", "A sponsored Reel", reel, lo, hi, `${n(v.value)} views × $${c} per 1,000 = ${$(reel)}`, SRC.izea, "Low"),
        item("post", "Post", "A sponsored post", reel / 1.25, lo / 1.25, hi / 1.25, `Reel ${$(reel)} ÷ 1.25 = ${$(reel / 1.25)}`, SRC.later, "Low"),
      ] };
    }
    case "x": {
      const v = viewsOf(i.medianViews, f, "views a post", "paid");
      const c = r((IG.mid / 1.25) * 0.4), mid = (v.value * c) / 1000;
      return { ...base, views: [v], deliverables: [
        item("post", "Post", "A sponsored post or thread", mid, null, null, `${n(v.value)} views × $${c} per 1,000 = ${$(mid)}`, SRC.collabstr, "Low"),
      ] };
    }
    case "linkedin": {
      const v = viewsOf(i.medianViews, f, "impressions a post", "paid");
      const mid = (v.value * 50) / 1000;
      return { ...base, views: [v], deliverables: [
        item("post", "Post", "A sponsored post", mid, (v.value * 30) / 1000, (v.value * 80) / 1000, `${n(v.value)} impressions × $50 per 1,000 = ${$(mid)}`, SRC.favikon, "Medium"),
      ] };
    }
  }
}

/**
 * A podcast's rates: host-read ads per 1,000 downloads a typical episode gets (Libsyn Ads). The number that counts is
 * downloads per episode, not the show's lifetime total.
 */
export interface PodcastWorth { perEpisode: number; deliverables: Deliverable[] }
export function podcastWorthFor(perEpisode: number): PodcastWorth | null {
  if (!(perEpisode > 0)) return null;
  const d = perEpisode, at = (c: number) => (d * c) / 1000;
  return {
    perEpisode: d,
    deliverables: [
      item("pre", "Pre-roll", "30 seconds, before the show", at(20), at(18), at(22), `${n(d)} downloads × $20 per 1,000 = ${$(at(20))}`, SRC.libsyn30, "Medium"),
      item("mid", "Mid-roll", "60 seconds, mid-show", at(25), at(21), at(26), `${n(d)} downloads × $25 per 1,000 = ${$(at(25))}`, SRC.libsyn, "High"),
      item("post", "Post-roll", "30 seconds at the end", at(18), null, null, `${n(d)} downloads × $18 per 1,000 = ${$(at(18))}`, SRC.postRoll, "Low"),
    ],
  };
}
