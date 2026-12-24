// Discovery: find military and veteran creators, guests and speakers.
//
// Three kinds of people come here for the same thing asked three ways: a
// brand looking for creators to sponsor, a podcaster looking for guests, an
// event looking for speakers. One engine answers all three: our own lineup
// first (verified, free, the people we know), then Influencers Club's index
// of creators across the networks.
//
// Influencers Club charges per answer, so every paid answer is cached and
// shared: a search page for a day (their picture links expire after a day),
// a creator's analytics for a month, a contact for good. Revealing a contact
// is the expensive, personal step, so each member gets an allowance a month.
import crypto from "node:crypto";
import { adminKeyOk } from "./adminKey.js";
import { COUNT_CACHE_MS, COUNT_SPENT_KEY, CountError, creditsOf, nichesOf, parseCountReq, runCount } from "./discoveryCount.js";
import { buildProfile } from "./creatorProfile.js";
import { registerPodcastRoutes } from "./podchaser.js";
import type { Express, Request, Response } from "express";
import { and, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { uploadPhoto } from "./photoStorage.js";
import { waitUntil } from "@vercel/functions";
import sharp from "sharp";
import { getAdminEmail, getSessionEmail, requireHostSession } from "./session.js";
import { ensureOrg, orgIdsOf, orgsOf } from "./orgs.js";
import { slackNote } from "./slack.js";
import { outOfCredits } from "./creditsAlert.js";
import { bioPages, pathOf, postifySubscriptions } from "../shared/schema.js";
import { parseBrands } from "../shared/bio.js";
import { ADDONS, FREE_DISCOVERY, HOUSE_DISCOVERY } from "../shared/tokens.js";
import {
  discoveryMembers,
  discoveryCache,
  discoveryLists,
  discoveryListItems,
  discoveryReveals,
  discoveryVisits,
  discoverySearches,
  discoveryIntros,
  discoveryLookups,
  podcasterProfiles,
  socialMetrics,
  postifyTokens,
} from "../shared/schema.js";

const BASE = "https://api-dashboard.influencers.club/public/v1";
export const PLATFORMS = ["instagram", "youtube", "tiktok", "twitter", "twitch"] as const;
type Platform = (typeof PLATFORMS)[number];
const FREE_REVEALS_PER_MONTH = FREE_DISCOVERY.reveals;
/** Credits a contact costs once the month's allowance is used. */
const REVEAL_CREDITS = 1;
const PROFILE_CREDITS = 1;
/** Brands, agencies, event planners and admins: Discovery is free for them (the first four checks of discoveryOpenTo). */
export async function isHouse(e: string): Promise<boolean> {
  if (await storage.isAdminEmail(e)) return true;
  if ((await orgsOf(e)).length) return true;
  const profile = await storage.getProfileByEmail(e).catch(() => undefined);
  const path = pathOf(profile?.interests);
  if (path === "brand" || path === "planner") return true;
  const [m] = await db.select({ role: discoveryMembers.role }).from(discoveryMembers).where(eq(discoveryMembers.email, e));
  return !!m && ["brand", "agency", "event"].includes(m.role);
}
/** This member's monthly allowances: Discovery Pro's (the add-on or the Pro plan), the house's, or the taste that comes with Scale and Pro. */
async function allowanceFor(email: string): Promise<{ reveals: number; lookups: number; searches: number; pro: boolean }> {
  const a = await storage.getAddon(email, "discovery");
  // "comped": given by an admin, no Stripe subscription behind it.
  if ((a && ["active", "trialing", "comped"].includes(a.status)) || (await onProPlan(email))) return { reveals: ADDONS.discovery.reveals, lookups: ADDONS.discovery.lookups, searches: ADDONS.discovery.searches, pro: true };
  if (await isHouse(email.trim().toLowerCase())) return { reveals: HOUSE_DISCOVERY.reveals, lookups: HOUSE_DISCOVERY.lookups, searches: Number.POSITIVE_INFINITY, pro: false };
  return { reveals: FREE_DISCOVERY.reveals, lookups: FREE_DISCOVERY.lookups, searches: FREE_DISCOVERY.searches, pro: false };
}
async function searchesThisMonth(email: string): Promise<number> {
  const start = new Date(); start.setUTCDate(1); start.setUTCHours(0, 0, 0, 0);
  const rows = await db.select({ id: discoverySearches.id }).from(discoverySearches).where(and(eq(discoverySearches.who, email), eq(discoverySearches.kind, "creators"), gte(discoverySearches.createdAt, start.toISOString())));
  return rows.length;
}
/** Verified creators: the house, Discovery Pro (it includes them), the Pro plan, or the $10 add-on. */
export async function verifiedOpenTo(email: string): Promise<boolean> {
  const e = email.trim().toLowerCase();
  if (!e) return false;
  if (await isHouse(e)) return true;
  for (const key of ["discovery", "verified"] as const) {
    const a = await storage.getAddon(e, key);
    if (a && ["active", "trialing", "comped"].includes(a.status)) return true;
  }
  return onProPlan(e);
}
/** The Pro plan includes Verified creators and Discovery Pro (Andrew, 21 Nov 2026: "Yes, include it", "both should be included"). Comped Pro counts too. */
export async function onProPlan(email: string): Promise<boolean> {
  const subs = await db.select({ plan: postifySubscriptions.plan, status: postifySubscriptions.status }).from(postifySubscriptions).where(eq(postifySubscriptions.email, email.trim().toLowerCase()));
  return subs.some((x) => x.plan === "pro" && ["active", "trialing", "past_due"].includes(x.status));
}
/**
 * May this person use Discovery (7 Oct)? It's a paid tool for creators: brands,
 * agencies and event planners have it free (finding creators is why they're
 * here); podcasters and creators get it with Scale or Pro, or the Discovery
 * add-on. Everyone else sees an upgrade screen.
 */
export async function discoveryOpenTo(email: string): Promise<boolean> {
  const e = email.trim().toLowerCase();
  if (!e) return false;
  if (await storage.isAdminEmail(e)) return true;
  if ((await orgsOf(e)).length) return true;
  const profile = await storage.getProfileByEmail(e).catch(() => undefined);
  const path = pathOf(profile?.interests);
  if (path === "brand" || path === "planner") return true;
  const [m] = await db.select({ role: discoveryMembers.role }).from(discoveryMembers).where(eq(discoveryMembers.email, e));
  if (m && ["brand", "agency", "event"].includes(m.role)) return true;
  if ((await allowanceFor(e)).pro) return true;
  const subs = await db.select({ status: postifySubscriptions.status }).from(postifySubscriptions).where(eq(postifySubscriptions.email, e));
  return subs.some((x) => ["active", "trialing", "past_due"].includes(x.status));
}

const PAGE_SIZE = 10;
/** Featured in the hero's demo ahead of our lineup, as platform:handle. Read from cache only. */
const SHOWCASE: string[] = ["instagram:dr.brittiniewick_dpt"];
const DAY = 86_400_000;

// ---------------------------------------------------------------------------
// Influencers Club
// ---------------------------------------------------------------------------

function key(): string {
  const k = (process.env.INFLUENCER_CLUB_API_KEY || "").trim();
  if (!k) throw new HttpError(503, "Discovery isn't connected yet.");
  return k;
}

class HttpError extends Error {
  constructor(public status: number, message: string, public extra?: Record<string, unknown>) {
    super(message);
  }
}

// ---- The credit budget (7 Oct): the account had 100 credits, so spending is
// capped per day. Past the cap, fresh reads stop and everything already paid
// for (searches a week, profiles a month) still shows.
/** What a call costs in Influencers Club credits (their price list). */
function priceOf(path: string, body: any): number {
  if (path === "/discovery/") return 0.01 * (Number(body?.paging?.limit) || 24);
  if (path === "/discovery/creators/similar/") return 0.01 * (Number(body?.paging?.limit) || 12);
  if (path.includes("/analytics/")) return 0.8;
  if (path.includes("/raw/")) return 0.03;
  if (path.includes("/profile/") || path.includes("/email/")) return 0.2;
  return 0.1;
}
const dayKey = () => `ic:spent:${new Date().toISOString().slice(0, 10)}`;
const monthKey = () => `ic:spent:${new Date().toISOString().slice(0, 7)}`;
async function readSpent(k: string): Promise<number> {
  const [row] = await db.select().from(discoveryCache).where(eq(discoveryCache.key, k));
  return row ? Number(row.payload) || 0 : 0;
}
async function addSpent(k: string, n: number) {
  const v = (await readSpent(k)) + n;
  await db.insert(discoveryCache).values({ key: k, payload: v.toFixed(2), createdAt: new Date().toISOString() })
    .onConflictDoUpdate({ target: discoveryCache.key, set: { payload: v.toFixed(2) } });
}
/** Today's cap in credits: the owner's setting, else 8. */
async function dailyCap(): Promise<number> {
  const v = Number(await storage.getSetting("ic_daily_cap"));
  return Number.isFinite(v) && v > 0 ? v : 8;
}
export async function icSpending(): Promise<{ today: number; month: number; cap: number }> {
  return { today: await readSpent(dayKey()), month: await readSpent(monthKey()), cap: await dailyCap() };
}

async function ic(path: string, body: unknown): Promise<any> {
  const cost = priceOf(path, body);
  if ((await readSpent(dayKey())) + cost > (await dailyCap())) {
    throw new HttpError(429, "Discovery has used today's search budget. Saved results still work; fresh searches and profiles open again tomorrow.");
  }
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${key()}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  // A 400 "No creator found" costs nothing; everything that answered did.
  if (res.ok) { await addSpent(dayKey(), cost); await addSpent(monthKey(), cost); }
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const msg = json?.detail || json?.message || json?.error || text.slice(0, 200);
    // Out of credits, or a brief it couldn't read: both are the user's to know.
    if (res.status === 402) throw new HttpError(402, "Discovery is out of search credits for the moment.");
    if (res.status === 400) {
      console.warn("discovery 400:", path, text.slice(0, 500));
      throw new HttpError(400, typeof msg === "string" ? msg : `That search couldn't be run. ${JSON.stringify(json).slice(0, 240)}`);
    }
    if (res.status >= 500) throw new HttpError(502, "The creator index couldn't build this one right now. Try again in a few minutes, or open another creator.");
    // Say what they said (a refused key and an empty balance both come back as 401/403).
    console.warn("discovery", res.status, path, text.slice(0, 300));
    throw new HttpError(502, `Couldn't reach the creator index (${res.status}${typeof msg === "string" && msg ? `: ${msg.slice(0, 160)}` : ""}).`);
  }
  return json;
}

/** Admin-only: a raw call, to read real response shapes. */
export async function probeIc(path: string, body: unknown): Promise<unknown> {
  if (path === "/accounts/credits/") return credits();
  if (!["/discovery/", "/creators/enrich/handle/analytics/", "/discovery/creators/similar/", "/creators/enrich/handle/raw/", "/creators/enrich/email/"].includes(path)) throw new HttpError(400, "Not a probe path.");
  return ic(path, body);
}

/** What's left on the account. Free to ask. */
export async function credits(): Promise<unknown> {
  const res = await fetch(`${BASE}/accounts/credits/`, { headers: { authorization: `Bearer ${key()}` } });
  return res.json().catch(() => ({ status: res.status }));
}

/** Read the first present value from a list of dotted paths. */
function pick(obj: any, ...paths: string[]): any {
  for (const p of paths) {
    let cur = obj;
    for (const k of p.split(".")) {
      if (cur == null) break;
      cur = cur[k];
    }
    if (cur !== undefined && cur !== null && cur !== "") return cur;
  }
  return undefined;
}
const num = (v: any): number | null => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

async function cached<T>(k: string, maxAgeMs: number, make: () => Promise<T>): Promise<T> {
  const [row] = await db.select().from(discoveryCache).where(eq(discoveryCache.key, k));
  if (row && Date.now() - Date.parse(row.createdAt) < maxAgeMs) return JSON.parse(row.payload) as T;
  const fresh = await make();
  const payload = JSON.stringify(fresh);
  const createdAt = new Date().toISOString();
  await db
    .insert(discoveryCache)
    .values({ key: k, payload, createdAt })
    .onConflictDoUpdate({ target: discoveryCache.key, set: { payload, createdAt } });
  return fresh;
}
const hash = (v: unknown) => crypto.createHash("sha1").update(JSON.stringify(v)).digest("hex").slice(0, 20);

// ---------------------------------------------------------------------------
// The sample search
// ---------------------------------------------------------------------------
// What every visitor sees before they search: one real search, bought once
// with every column filled (growth, audience country, niches) and kept for
// good under its own key, so showing it never costs a credit. Rebuilt only
// by an admin (POST /api/admin/discover/sample).
export const SAMPLE_QUERY = "Military spouse lifestyle creators";
const SAMPLE_PLATFORM = "instagram";
const SAMPLE_KEY = "sample:v1";
export interface SamplePayload { q: string; platform: string; total: number; understood: unknown; results: (CreatorCard & { extra: RowExtra | null })[]; builtAt: string }
let sampleMemo: { at: number; value: SamplePayload | null } | null = null;
export async function readSample(): Promise<SamplePayload | null> {
  if (sampleMemo && Date.now() - sampleMemo.at < 5 * 60_000) return sampleMemo.value;
  const [row] = await db.select().from(discoveryCache).where(eq(discoveryCache.key, SAMPLE_KEY));
  const value = row ? (JSON.parse(row.payload) as SamplePayload) : null;
  // Only a real answer is remembered: an empty one would hide a fresh build.
  if (value) sampleMemo = { at: Date.now(), value };
  return value;
}
/** A creator in the sample: their profile opens for anyone and its analytics never expire. */
async function inSample(platform: string, handle: string): Promise<boolean> {
  const s = await readSample();
  return !!s?.results.some((r) => r.platform === platform && r.handle.toLowerCase() === handle.toLowerCase());
}

/**
 * The account as the platform shows it, with its latest posts — Influencers
 * Club's "raw" read, 0.03 credits. Shared by the profile and by Enrich, and
 * kept a week so a creator looked up twice is paid for once. Posts are trimmed
 * before they're stored: a YouTube answer carries fifty full descriptions.
 */
export async function rawAccount(platform: string, handle: string): Promise<any | null> {
  return cached(`raw:${platform}:${handle.toLowerCase()}`, 7 * DAY, async () => {
    const r = await ic("/creators/enrich/handle/raw/", { handle, platform });
    const acct = r?.result?.[platform] ?? null;
    if (!acct) return null;
    const cut = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : v);
    acct.post_data = (Array.isArray(acct.post_data) ? acct.post_data : []).slice(0, 15).map((p: any) => ({
      ...p,
      caption: cut(p?.caption, 600),
      description: cut(p?.description, 300),
      localized: undefined,
      media: Array.isArray(p?.media) ? p.media.slice(0, 2) : p?.media,
    }));
    return acct;
  });
}

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

export interface CreatorCard {
  platform: string;
  handle: string;
  name: string;
  picture: string;
  followers: number | null;
  engagement: number | null;
  branch: string;
  /** On our lineup: verified by us, with their show. */
  verified?: { show: string; host: string; serviceStatus: string; slotLabel: string } | null;
  /** A member who said yes to brands (7 Oct): on MilitaryVoices, with their media kit when they have one. */
  member?: { show: string; host: string; serviceStatus: string; kit: string } | null;
  profileId?: number;
  signupId?: number;
  quality?: number | null;
  /** Their link, only on the server, for keeping the picture. */
  rawPicture?: string;
  /** Their other networks, where we know them. */
  channels?: string[];
  /** The platform's own blue check (not our gold one). */
  platformVerified?: boolean;
  /** The platform's category for the account, e.g. "Shopping & Retail". */
  category?: string;
  /** The list columns, from an analytics read we already hold. */
  extra?: RowExtra | null;
}

/** What a results row can show beyond the search answer: read from cache, never bought here. */
export interface RowExtra {
  growth: { monthsAgo: number; pct: number }[];
  growth6m: number | null;
  country: { name: string; code: string; pct: number } | null;
  niches: { name: string; pct: number }[];
  collabs: string[];
  collabCount: number;
}

function rowExtra(platform: string, raw: any): RowExtra | null {
  const a = raw?.[platform] ?? raw;
  if (!a) return null;
  const aud = a.audience?.audience_followers?.data ?? a.audience?.audience_likers?.data ?? a.audience?.audience_commenters?.data ?? {};
  const growth = Object.entries(a.creator_follower_growth ?? {})
    .map(([k, v]) => ({ monthsAgo: Number(String(k).match(/\d+/)?.[0] ?? 0), pct: num(v) }))
    .filter((x): x is { monthsAgo: number; pct: number } => !!x.monthsAgo && x.pct != null)
    .sort((x, y) => y.monthsAgo - x.monthsAgo)
    .map((x) => ({ ...x, pct: Math.round(x.pct * 100) / 100 }));
  const c0 = (Array.isArray(aud.audience_geo?.countries) ? aud.audience_geo.countries : []).slice().sort((x: any, y: any) => (num(y?.weight) ?? 0) - (num(x?.weight) ?? 0))[0];
  const niches = (Array.isArray(aud.audience_interests) ? aud.audience_interests : [])
    .map((i: any) => ({ name: String(i?.name ?? ""), pct: Math.round((num(i?.weight) ?? 0) * 1000) / 10 }))
    .filter((i: { name: string; pct: number }) => i.name && i.pct > 0)
    .sort((x: { pct: number }, y: { pct: number }) => y.pct - x.pct)
    .slice(0, 3);
  const sponsors = (Array.isArray(a.past_sponsors) ? a.past_sponsors : []).map((x: any) => String(x?.handle ?? x?.brand ?? "")).filter(Boolean);
  return {
    growth,
    growth6m: growth.find((g) => g.monthsAgo === 6)?.pct ?? null,
    country: c0 ? { name: String(c0.name ?? ""), code: String(c0.code ?? ""), pct: Math.round((num(c0.weight) ?? 0) * 1000) / 10 } : null,
    niches,
    collabs: sponsors.slice(0, 3),
    collabCount: sponsors.length,
  };
}

/** Their other networks, read off the links in their bio. */
const CHANNEL_HOSTS: [string, RegExp][] = [
  ["youtube", /(^|\.)(youtube\.com|youtu\.be)$/i],
  ["tiktok", /(^|\.)tiktok\.com$/i],
  ["x", /(^|\.)(x\.com|twitter\.com)$/i],
  ["instagram", /(^|\.)instagram\.com$/i],
  ["facebook", /(^|\.)(facebook\.com|fb\.com)$/i],
  ["linkedin", /(^|\.)linkedin\.com$/i],
  ["twitch", /(^|\.)twitch\.tv$/i],
];
function channelsFromLinks(links: unknown, own: string): string[] {
  const out = new Set<string>();
  for (const l of Array.isArray(links) ? links : []) {
    let host = "";
    try { host = new URL(String(l).startsWith("http") ? String(l) : `https://${l}`).hostname; } catch { continue; }
    for (const [name, re] of CHANNEL_HOSTS) if (re.test(host) && name !== own) out.add(name);
  }
  return Array.from(out);
}

/**
 * The cheap columns, for every row of a page: other channels, the platform's
 * blue check and its category, from the raw read (0.03 credits a creator,
 * kept a week — a repeat search costs nothing). The search itself returns
 * only a name, a picture, followers and engagement; growth, audience country
 * and niches need the full read and stay with it.
 */
async function withBasics<T extends CreatorCard>(rows: T[]): Promise<T[]> {
  return Promise.all(
    rows.map(async (r) => {
      if (!r.platform || !r.handle || r.verified) return r;
      try {
        // Only a read we already hold: buying one per row cost ~0.7 credits a search.
        const [held] = await db.select().from(discoveryCache).where(eq(discoveryCache.key, `raw:${r.platform}:${r.handle.toLowerCase()}`));
        const acct = held ? JSON.parse(held.payload) : null;
        if (!acct) return r;
        const channels = Array.from(new Set([...(r.channels ?? []), ...channelsFromLinks(acct.links_in_bio, r.platform)]));
        return { ...r, channels, platformVerified: Boolean(acct.is_verified), category: String(acct.category ?? "") || undefined };
      } catch {
        return r;
      }
    }),
  );
}

/** Fill the list columns for whichever rows we already hold analytics for. */
async function withExtras<T extends { platform: string; handle: string }>(rows: T[]): Promise<(T & { extra: RowExtra | null })[]> {
  const keys = Array.from(new Set(rows.filter((r) => r.platform && r.handle).map((r) => `analytics:${r.platform}:${r.handle.toLowerCase()}`)));
  const found = keys.length ? await db.select().from(discoveryCache).where(inArray(discoveryCache.key, keys)) : [];
  const by = new Map(found.map((f) => [f.key, f.payload]));
  return rows.map((r) => {
    const hit = by.get(`analytics:${r.platform}:${r.handle.toLowerCase()}`);
    let extra: RowExtra | null = null;
    if (hit) {
      try {
        extra = rowExtra(r.platform, JSON.parse(hit).raw);
      } catch {
        /* an odd cache row: the columns just stay empty */
      }
    }
    return { ...r, extra };
  });
}

const BRANCHES: [string, RegExp][] = [
  ["Marine Corps", /\b(usmc|marine corps|marines?|semper fi|devil ?dog)\b/i],
  ["Army", /\b(army|soldier|airborne|ranger|green beret|hooah)\b/i],
  ["Navy", /\b(navy|usn|sailor|seal|corpsman)\b/i],
  ["Air Force", /\b(air force|usaf|airman)\b/i],
  ["Coast Guard", /\b(coast guard|uscg)\b/i],
  ["Space Force", /\b(space force|ussf|guardian)\b/i],
  ["Military spouse", /\b(mil ?spouse|military (wife|spouse|husband)|milso)\b/i],
];
function branchOf(text: string): string {
  for (const [b, re] of BRANCHES) if (re.test(text)) return b;
  return "";
}

/** Their picture links expire; ours go through a proxy that the browser caches. */
const img = (u: string) => (u ? `/api/discover/img?u=${encodeURIComponent(u)}` : "");
/**
 * A creator's picture, kept by us. Their link expires after a day and the
 * same creator gets a new link each time, so we key by platform and handle:
 * the first time we see a picture it's saved to our storage and every later
 * view is our copy. Refreshed after two months.
 */
const pic = (platform: string, handle: string, u: string) =>
  handle ? `/api/discover/pic/${platform}/${encodeURIComponent(handle.toLowerCase())}${u ? `?u=${encodeURIComponent(u)}` : ""}` : img(u);
const PIC_HOSTS = /(^|\.)(cdninstagram\.com|fbcdn\.net|ytimg\.com|ggpht\.com|googleusercontent\.com|tiktokcdn(-us)?\.com|ibyteimg\.com|twimg\.com|jtvnw\.net|influencers\.club|amazonaws\.com|cloudfront\.net|imgix\.net|influencersclub\.workers\.dev|onsocial\.ai)$/i;
async function savePicture(platform: string, handle: string, u: string): Promise<string | null> {
  const k = `pic:${platform}:${handle.toLowerCase()}`;
  const [row] = await db.select().from(discoveryCache).where(eq(discoveryCache.key, k));
  if (row && Date.now() - Date.parse(row.createdAt) < 60 * DAY) return JSON.parse(row.payload).url as string;
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return row ? (JSON.parse(row.payload).url as string) : null;
  }
  if (url.protocol !== "https:" || !PIC_HOSTS.test(url.hostname)) return row ? (JSON.parse(row.payload).url as string) : null;
  try {
    const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } });
    if (!r.ok || !(r.headers.get("content-type") ?? "").startsWith("image/")) throw new Error(`picture ${r.status}`);
    const small = await sharp(Buffer.from(await r.arrayBuffer())).rotate().resize(320, 320, { fit: "cover" }).jpeg({ quality: 84 }).toBuffer();
    const saved = await uploadPhoto(`discovery/${platform}-${handle.toLowerCase().replace(/[^a-z0-9._-]/g, "_")}-${Date.now()}.jpg`, small);
    const createdAt = new Date().toISOString();
    await db.insert(discoveryCache).values({ key: k, payload: JSON.stringify({ url: saved }), createdAt }).onConflictDoUpdate({ target: discoveryCache.key, set: { payload: JSON.stringify({ url: saved }), createdAt } });
    return saved;
  } catch {
    return row ? (JSON.parse(row.payload).url as string) : null;
  }
}
/** Keep every picture in a fresh answer, after the answer has gone back. */
function keepPictures(cards: { platform: string; handle: string; rawPicture?: string }[]) {
  const work = (async () => {
    for (const c of cards) if (c.handle && c.rawPicture) await savePicture(c.platform, c.handle, c.rawPicture).catch(() => null);
  })();
  try {
    waitUntil(work);
  } catch {
    /* not on Vercel: it simply runs */
  }
}

function toCard(platform: string, a: any): CreatorCard {
  const p = a?.profile ?? a ?? {};
  const name = String(pick(p, "full_name", "fullname", "name") ?? "");
  const handle = String(pick(p, "username", "handle", "custom_url") ?? a?.user_id ?? "").replace(/^@/, "");
  const bio = String(pick(p, "biography", "bio", "description") ?? "");
  let eng = num(pick(p, "engagement_percent", "engagement_rate"));
  if (eng != null && eng > 0 && eng < 1 && !pick(p, "engagement_percent")) eng = eng * 100;
  const raw = String(pick(p, "picture", "profile_picture", "avatar") ?? "");
  return {
    platform,
    handle,
    name: name || handle,
    picture: pic(platform, handle, raw),
    rawPicture: raw,
    followers: num(pick(p, "followers", "subscribers", "number_of_followers")),
    engagement: eng,
    branch: branchOf(`${name} ${handle} ${bio}`),
  };
}

// ---------------------------------------------------------------------------
// Our own creators: verified, free, first
// ---------------------------------------------------------------------------

/**
 * A podcaster's audience for their media kit, from what we already hold: the
 * account My analytics reads (their lineup match, or their biggest connected
 * Instagram, YouTube or TikTok). Never buys anything; null when we hold nothing.
 */
export async function audienceFor(email: string): Promise<import("../shared/bio.js").BioAudience | null> {
  email = email.trim().toLowerCase();
  const ev = await storage.getFeaturedEvent().catch(() => null);
  const mine = ev ? (await storage.listSignups(ev.id)).filter((x) => x.status !== "cancelled" && x.email.trim().toLowerCase() === email) : [];
  const card = mine.length ? (await verifiedCreators()).find((c) => mine.some((x) => x.id === c.signupId) && c.handle) : undefined;
  const tries: { platform: string; handle: string }[] = card ? [{ platform: card.platform, handle: card.handle }] : [];
  const [prof] = await db.select().from(podcasterProfiles).where(eq(podcasterProfiles.email, email));
  let accounts: { platform: string; username: string; followers?: number }[] = [];
  try { accounts = JSON.parse(prof?.socialAccounts || "[]"); } catch { /* none */ }
  accounts.filter((a) => ["instagram", "youtube", "tiktok"].includes(String(a.platform)) && a.username).sort((x, y) => (y.followers ?? 0) - (x.followers ?? 0)).forEach((a) => tries.push({ platform: a.platform, handle: a.username }));
  for (const t of tries) {
    const h = t.handle.replace(/^@/, "").toLowerCase();
    const [an] = await db.select().from(discoveryCache).where(eq(discoveryCache.key, `analytics:${t.platform}:${h}`));
    if (!an) continue;
    const [rw] = await db.select().from(discoveryCache).where(eq(discoveryCache.key, `raw:${t.platform}:${h}`));
    const full = JSON.parse(an.payload);
    const p = buildProfile(t.platform, h, full.raw ?? full, rw ? JSON.parse(rw.payload) : null, full.fetchedAt ?? an.createdAt);
    const aud = (p.audiences.followers ?? p.audiences.likers ?? p.audiences.commenters) as any;
    return {
      platform: t.platform,
      handle: t.handle.replace(/^@/, ""),
      asOf: full.fetchedAt ?? an.createdAt,
      followers: p.identity.followers ?? null,
      engagementRate: p.signals.engagementRate ?? null,
      realPct: p.signals.realPct ?? null,
      medianViews: p.content.reelsMedianViews ?? p.content.medianViewsLong ?? null,
      reelsMedianViews: p.content.reelsMedianViews ?? null,
      medianViewsLong: p.content.medianViewsLong ?? null,
      medianViewsShorts: p.content.medianViewsShorts ?? null,
      avgViewsShorts: p.content.avgViewsShorts ?? null,
      femalePct: p.signals.femalePct ?? null,
      malePct: p.signals.malePct ?? null,
      ages: (aud?.ages ?? []).slice(0, 6),
      countries: (aud?.countries ?? []).slice(0, 5),
      states: (aud?.states ?? []).slice(0, 5),
      interests: (aud?.interests ?? []).slice(0, 8).map((i: { name: string }) => i.name),
      affinity: (aud?.brandAffinity ?? []).slice(0, 8).map((b: { name: string }) => b.name),
      pastSponsors: (p.brands?.pastSponsors ?? []).slice(0, 8).map((b: { handle: string }) => b.handle),
    };
  }
  return null;
}

/** Our own bookings, under either spelling of the house address: not creators. */
const HOUSE_SIGNUPS = new Set(["hello@militaryvoice.ai", "hello@militaryvoices.ai", "andrew@smartloads.io"]);
async function verifiedCreators(): Promise<(CreatorCard & { match: string })[]> {
  const ev = await storage.getFeaturedEvent();
  const signups = (await storage.listSignups(ev.id)).filter((s) => s.status !== "cancelled" && !HOUSE_SIGNUPS.has(s.email.trim().toLowerCase()));
  const emails = signups.map((s) => s.email.trim().toLowerCase());
  const profiles = emails.length ? await db.select().from(podcasterProfiles).where(inArray(podcasterProfiles.email, emails)) : [];
  const when = (slot: number) =>
    new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(Date.parse(ev.startAtUtc) + slot * ev.slotMinutes * 60_000)) + " ET";
  const enrichedRows = signups.length ? await db.select().from(discoveryCache).where(inArray(discoveryCache.key, signups.map((s) => `verified:${s.id}`))) : [];
  const enrichedBySignup = new Map(enrichedRows.map((r) => [Number(r.key.split(":")[1]), JSON.parse(r.payload) as { platform: string; handle: string; reach: number; engagement: number | null; quality: number | null }]));
  return signups
    .sort((a, b) => a.slotIndex - b.slotIndex)
    .map((s) => {
      const prof = profiles.find((p) => p.email.trim().toLowerCase() === s.email.trim().toLowerCase());
      let accounts: { platform: string; username: string; followers?: number; url?: string }[] = [];
      try {
        accounts = JSON.parse(s.socialAccounts || prof?.socialAccounts || "[]");
      } catch {
        /* none */
      }
      const enriched = enrichedBySignup.get(s.id);
      const best = enriched ? { platform: enriched.platform, username: enriched.handle } : [...accounts].sort((x, y) => (y.followers ?? 0) - (x.followers ?? 0))[0];
      const total = enriched?.reach ?? accounts.reduce((n, a) => n + (a.followers ?? 0), 0);
      const branch = prof?.branch && !["none", "not applicable", "n/a", ""].includes(prof.branch.trim().toLowerCase()) ? prof.branch : "";
      return {
        platform: best?.platform ?? "",
        handle: best?.username ?? "",
        name: s.hostName.trim(),
        picture: s.photoUrl,
        followers: total || null,
        engagement: enriched?.engagement ?? null,
        quality: enriched?.quality ?? null,
        signupId: s.id,
        branch,
        verified: { show: s.podcastName.trim(), host: s.hostName.trim(), serviceStatus: prof?.serviceStatus ?? "", slotLabel: when(s.slotIndex) },
        channels: Array.from(new Set(accounts.map((a) => String(a.platform ?? "").toLowerCase()).filter((p) => p && p !== (best?.platform ?? "")))),
        match: `${s.podcastName} ${s.hostName} ${branch} ${prof?.serviceStatus ?? ""} podcast podcaster guest speaker veteran military`.toLowerCase(),
      };
    });
}

/**
 * Members who chose to be found by brands (Profile → Let brands find me), and
 * aren't already on the lineup above. Their card shows what they gave us; their
 * SmartLink's Brands page is the media kit a brand opens.
 */
async function openToBrandsCreators(): Promise<(CreatorCard & { match: string })[]> {
  const rows = (await db.select().from(podcasterProfiles).where(eq(podcasterProfiles.openToBrands, true)))
    .filter((p) => p.hostName.trim() && pathOf(p.interests) !== "brand");
  if (!rows.length) return [];
  const onLineup = new Set((await storage.listSignups((await storage.getFeaturedEvent()).id)).filter((s) => s.status !== "cancelled").map((s) => s.email.trim().toLowerCase()));
  const pages = await db.select({ email: bioPages.email, handle: bioPages.handle, published: bioPages.published, brands: bioPages.brands }).from(bioPages).where(inArray(bioPages.email, rows.map((r) => r.email)));
  return rows.filter((p) => !onLineup.has(p.email.trim().toLowerCase())).map((p) => {
    let accounts: { platform: string; username: string; followers?: number }[] = [];
    try { accounts = JSON.parse(p.socialAccounts || "[]"); } catch { /* none */ }
    const best = [...accounts].sort((x, y) => (y.followers ?? 0) - (x.followers ?? 0))[0];
    const total = accounts.reduce((n, a) => n + (a.followers ?? 0), 0);
    const branch = p.branch && !["none", "not applicable", "n/a", ""].includes(p.branch.trim().toLowerCase()) ? p.branch : "";
    const page = pages.find((x) => x.email.trim().toLowerCase() === p.email.trim().toLowerCase() && x.published && x.handle);
    const kitOn = Boolean(page && parseBrands(page.brands).on);
    return {
      platform: best?.platform ?? "", handle: best?.username ?? "", name: p.hostName.trim(), picture: p.photoUrl, followers: total || null, engagement: null, quality: null, branch,
      profileId: p.id,
      member: { show: p.podcastName.trim(), host: p.hostName.trim(), serviceStatus: p.serviceStatus ?? "", kit: page ? `/${page.handle}${kitOn ? "/brands" : ""}` : "" },
      channels: Array.from(new Set(accounts.map((a) => String(a.platform ?? "").toLowerCase()).filter((x) => x && x !== (best?.platform ?? "")))),
      match: `${p.podcastName} ${p.hostName} ${branch} ${p.serviceStatus ?? ""} ${p.interests} podcast podcaster creator guest speaker veteran military`.toLowerCase(),
    };
  });
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

async function memberFor(email: string) {
  const [m] = await db.select().from(discoveryMembers).where(eq(discoveryMembers.email, email));
  if (m) return m;
  // Everyone already on MilitaryVoices has Discovery: their account gets it the
  // first time they come, as a podcaster, with nothing to fill in.
  const profile = email ? await storage.getProfileByEmail(email) : undefined;
  if (!profile) return undefined;
  const [row] = await db
    .insert(discoveryMembers)
    .values({ email, role: "podcaster", orgName: profile.podcastName?.trim() || "", source: "existing-account", createdAt: new Date().toISOString() })
    .onConflictDoNothing()
    .returning();
  return row ?? (await db.select().from(discoveryMembers).where(eq(discoveryMembers.email, email)))[0];
}
/**
 * Growth (free) creators get a taste of Discovery for life (Andrew, 23 Nov 2026, "B: searches too"): 3 searches
 * and 3 full profiles, each counted on its own, no contacts. A search they've run before (or its next page) and a
 * profile they've opened before cost nothing. Only the search and full-profile routes let them in; everything else
 * (contacts, bulk look-ups, similar, lists, podcasts) still says upgrade.
 */
const FREE_TASTE = { searches: 3, lookups: 3 } as const;
type FreeState = { searches: { used: number; allowance: number; left: number }; lookups: { used: number; allowance: number; left: number }; upgrade: boolean };
async function freeState(email: string): Promise<FreeState> {
  const [[s], [l]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(discoveryCache).where(sql`${discoveryCache.key} like ${`fsearch:${email}:%`}`),
    db.select({ n: sql<number>`count(distinct ${discoveryLookups.subject})::int` }).from(discoveryLookups).where(and(eq(discoveryLookups.email, email), eq(discoveryLookups.kind, "profile"))),
  ]);
  const one = (used: number, allowance: number) => ({ used: Math.min(used, allowance), allowance, left: Math.max(0, allowance - used) });
  const searches = one(s?.n ?? 0, FREE_TASTE.searches), lookups = one(l?.n ?? 0, FREE_TASTE.lookups);
  return { searches, lookups, upgrade: searches.left === 0 || lookups.left === 0 };
}
const upgrade = (msg: string, free?: FreeState) => new HttpError(402, msg, { upgrade: true, ...(free ? { free } : {}) });
/** Out of credits (not of a plan): the page opens the credit packs and plans (24 Nov). */
const OUT_OF_CREDITS = { upgrade: true, credits: true };
async function requireMember(req: Request, opts: { free?: boolean } = {}): Promise<{ email: string; member: NonNullable<Awaited<ReturnType<typeof memberFor>>>; free: boolean }> {
  // Admins always have Discovery: by their admin session, or the admin key.
  const adminEmail = getAdminEmail(req);
  if (adminEmail || (await adminKeyOk(req))) {
    // admin@ is only the identity for admin-key calls (scripts): an internal key, never sent or shown. It keeps the old
    // spelling because those calls' lookups and searches are stored under it (27 Nov).
    const e = (adminEmail || "admin@militaryvoice.ai").toLowerCase();
    return { email: e, member: (await memberFor(e)) ?? { id: 0, email: e, role: "admin", orgName: "MilitaryVoices", source: "admin", createdAt: "" }, free: false };
  }
  const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
  if (!email) throw new HttpError(401, "Create your free account to search.");
  const member = await memberFor(email);
  if (!member) throw new HttpError(403, "Add Discovery to your account to search.");
  if (!(await discoveryOpenTo(email))) {
    if (opts.free) return { email, member, free: true };
    throw upgrade("Discovery comes with Scale and Pro. Upgrade to search creators.");
  }
  return { email, member, free: false };
}
/** The saved lists someone can see: their own, and their organizations'. */
async function listsOf(email: string) {
  const ids = await orgIdsOf(email);
  return ids.length ? or(eq(discoveryLists.email, email), inArray(discoveryLists.orgId, ids)) : eq(discoveryLists.email, email);
}
async function revealsThisMonth(email: string): Promise<number> {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const rows = await db
    .select({ id: discoveryReveals.id })
    .from(discoveryReveals)
    .where(and(eq(discoveryReveals.email, email), gte(discoveryReveals.createdAt, start.toISOString())));
  return rows.length;
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

function send(res: Response, fn: () => Promise<unknown>) {
  fn()
    .then((body) => res.json(body))
    .catch((err: any) => {
      const status = err instanceof HttpError ? err.status : 500;
      if (status >= 500) console.error("discovery:", err);
      res.status(status).json({ message: err?.message ?? "Something went wrong.", ...(err instanceof HttpError && err.extra ? err.extra : {}) });
    });
}
const asPlatform = (v: unknown): Platform => (PLATFORMS.includes(String(v) as Platform) ? (String(v) as Platform) : "instagram");

// ---------------------------------------------------------------------------
// Search filters: the ones a brand manager actually reaches for, whitelisted
// into Influencers Club's shape. Anything unknown is dropped, not forwarded.
// ---------------------------------------------------------------------------

function readFilters(raw: any): Record<string, unknown> {
  const f: Record<string, unknown> = {};
  if (!raw || typeof raw !== "object") return f;
  const text = (v: unknown, n = 60) => String(v ?? "").trim().slice(0, n);
  const words = (v: unknown) => (Array.isArray(v) ? v : String(v ?? "").split(","))
    .map((w) => text(w, 40))
    .filter((w) => w.length > 1)
    .slice(0, 10);
  const pct = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 && n <= 100 ? n : null;
  };
  if (text(raw.location)) f.location = [text(raw.location)];
  if (raw.gender === "male" || raw.gender === "female") f.gender = raw.gender;
  const eng = Number(raw.engagementMin);
  if (Number.isFinite(eng) && eng > 0 && eng <= 50) f.engagement_percent = { min: eng };
  if (raw.lastPost === "90" || raw.lastPost === "365") f.last_post = raw.lastPost;
  if (raw.verifiedOnly === true) f.is_verified = true;
  if (raw.brandDeals === true) f.has_done_brand_deals = true;
  if (raw.excludePrivate === true) f.exclude_private_profile = true;
  if (raw.hasPodcast === true) f.creator_has = { has_podcast: true };
  if (words(raw.keywordsInBio).length) f.keywords_in_bio = words(raw.keywordsInBio);
  if (words(raw.excludeKeywords).length) f.exclude_keywords_in_bio = words(raw.excludeKeywords);
  if (words(raw.hashtags).length) f.hashtags = words(raw.hashtags).map((h) => h.replace(/^#/, ""));
  const audience: Record<string, unknown> = {};
  if (text(raw.audienceCountry)) audience.location = [{ name: text(raw.audienceCountry), type: "country", min_pct: pct(raw.audienceCountryMin) ?? 30 }];
  if (raw.audienceGender === "male" || raw.audienceGender === "female") audience.gender = { type: raw.audienceGender, min_pct: pct(raw.audienceGenderMin) ?? 50 };
  if (["normal", "good", "high", "best"].includes(raw.credibility)) audience.credibility = raw.credibility;
  if (Object.keys(audience).length) f.audience = audience;
  return f;
}

// ---------------------------------------------------------------------------
// Enrich
// ---------------------------------------------------------------------------

const ENRICH_BATCH = 10;
const platformName = (p: string) => ({ instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok", twitter: "X", twitch: "Twitch" })[p] ?? p;

/** What someone typed or pasted, read as a lookup. Links name their own platform. */
export function parseLookup(raw: string, fallback: Platform): { kind: "email"; email: string } | { kind: "handle"; platform: Platform; handle: string } | null {
  const v = raw.trim().replace(/^["'<(]+|[">)'.,;]+$/g, "");
  if (!v) return null;
  if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v)) return { kind: "email", email: v.toLowerCase() };
  let platform: Platform = fallback;
  let handle = v;
  const m = v.match(/^(?:https?:\/\/)?(?:www\.|m\.)?(instagram\.com|youtube\.com|youtu\.be|tiktok\.com|x\.com|twitter\.com|twitch\.tv)\/(.*)$/i);
  if (m) {
    const host = m[1].toLowerCase();
    const path = m[2].split(/[?#]/)[0].split("/").filter(Boolean);
    platform = host.startsWith("instagram") ? "instagram" : host.startsWith("youtu") ? "youtube" : host.startsWith("tiktok") ? "tiktok" : host.startsWith("twitch") ? "twitch" : "twitter";
    handle = platform === "youtube" ? (path.find((x) => x.startsWith("@")) ?? (["c", "user", "channel"].includes(path[0]) ? path[1] : path[0]) ?? "") : (path[0] ?? "");
  }
  handle = handle.replace(/^@/, "").trim();
  return /^[A-Za-z0-9._-]{1,80}$/.test(handle) && !["p", "reel", "watch", "explore"].includes(handle.toLowerCase()) ? { kind: "handle", platform, handle } : null;
}

async function isFresh(k: string, maxAgeMs: number): Promise<boolean> {
  const [row] = await db.select({ createdAt: discoveryCache.createdAt }).from(discoveryCache).where(eq(discoveryCache.key, k));
  return !!row && Date.now() - Date.parse(row.createdAt) < maxAgeMs;
}

async function lookupsThisMonth(email: string): Promise<number> {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const rows = await db.select({ id: discoveryLookups.id }).from(discoveryLookups).where(and(eq(discoveryLookups.email, email), gte(discoveryLookups.createdAt, start.toISOString())));
  return rows.length;
}

/** Who searched for what: an admin, a signed-in member, or a visitor. Never fails a search. */
export async function logSearch(req: Request, kind: string, mode: string, q: string, platform: string, results: number): Promise<void> {
  const admin = (getAdminEmail(req) ?? "").trim().toLowerCase();
  const who = admin ? `admin:${admin}` : (getSessionEmail(req) ?? "").trim().toLowerCase() || "visitor";
  await db.insert(discoverySearches).values({ who, kind, mode, q: q.slice(0, 200), platform, results, createdAt: new Date().toISOString() }).catch((e) => console.warn("search log:", (e as Error).message));
}


/** The account Discovery reads as theirs: their Verified creator card, else their biggest connected Instagram, YouTube, TikTok or X. */
async function myHandle(email: string) {
  const ev = await storage.getFeaturedEvent();
  const mine = (await storage.listSignups(ev.id)).filter((s) => s.status !== "cancelled" && s.email.trim().toLowerCase() === email);
  const card = (await verifiedCreators()).find((c) => mine.some((s) => s.id === c.signupId) && c.handle);
  let platform = card?.platform ?? "";
  let handle = card?.handle ?? "";
  let peekFollowers: number | null = null;
  if (!handle) {
    const [prof] = await db.select().from(podcasterProfiles).where(eq(podcasterProfiles.email, email));
    let accounts: { platform: string; username?: string; url?: string; followers?: number }[] = [];
    try { accounts = JSON.parse(prof?.socialAccounts || "[]"); } catch { /* none */ }
    // The index covers Instagram, YouTube, TikTok and X. A connected account may carry only its link, so the handle comes from there.
    const handleOf = (a: { username?: string; url?: string }) => String(a.username || "").replace(/^@/, "").trim() || (String(a.url || "").match(/(?:instagram\.com|tiktok\.com|x\.com|twitter\.com|youtube\.com)\/(?:channel\/|c\/|user\/)?@?([A-Za-z0-9._-]+)/i)?.[1] ?? "");
    const covered = (a: { platform: string }) => ["instagram", "youtube", "tiktok", "x", "twitter"].includes(String(a.platform));
    const best = accounts.filter((a) => covered(a) && handleOf(a)).sort((x, y) => (y.followers ?? 0) - (x.followers ?? 0))[0];
    platform = best ? (best.platform === "x" ? "twitter" : best.platform) : "";
    handle = best ? handleOf(best) : "";
    peekFollowers = best?.followers ?? null;
  }
  return { platform, handle, card, peekFollowers };
}

/**
 * Their own Discovery numbers from what we already hold (the 30-day analytics row), never an index read: the dashboard's
 * "Your Discovery" card and the browser extension use this, so neither spends Influencers Club credits.
 */
export async function myDiscoveryPeek(email: string): Promise<{ none: true } | { cached: false; platform: string; handle: string } | { cached: true; platform: string; handle: string; credibility: number | null; followers: number | null }> {
  const { platform, handle, peekFollowers } = await myHandle(email);
  if (!handle) return { none: true };
  const [row] = await db.select().from(discoveryCache).where(eq(discoveryCache.key, `analytics:${asPlatform(platform)}:${handle.toLowerCase()}`));
  if (!row || Date.now() - Date.parse(row.createdAt) > 30 * DAY) return { cached: false, platform, handle };
  let a: any = {};
  try { a = JSON.parse(row.payload); } catch { /* unreadable: treat as none */ }
  const followers = num(pick(a?.raw ?? {}, "follower_count", "followers", "number_of_followers", "subscriber_count")) ?? (typeof peekFollowers === "number" ? peekFollowers : null);
  return { cached: true, platform, handle, credibility: num(a?.audience?.credibility) ?? null, followers };
}

export function registerDiscoveryRoutes(app: Express): void {
  registerPodcastRoutes(app, requireMember);
  /** Who's asking: signed in or not, and whether Discovery is on their account. */
  app.get("/api/discover/me", (req, res) =>
    send(res, async () => {
      res.set("Cache-Control", "no-store");
      const adminEmail = (getAdminEmail(req) ?? "").toLowerCase();
      const email = ((getSessionEmail(req) ?? "") || adminEmail).trim().toLowerCase();
      if (!email) return { signedIn: false };
      const member = (await memberFor(email)) ?? (adminEmail ? { role: "admin", orgName: "MilitaryVoices", createdAt: "" } : undefined);
      const profile = await storage.getProfileByEmail(email);
      return {
        signedIn: true,
        email,
        isPodcaster: !!profile,
        member: member ? { role: member.role, orgName: member.orgName, since: member.createdAt } : null,
        reveals: member ? { used: await revealsThisMonth(email), allowance: (await allowanceFor(email)).reveals, unlimited: !!adminEmail } : null,
        credits: member ? await storage.tokenBalance(email) : 0,
        discoveryPro: member ? (await allowanceFor(email)).pro : false,
        searches: member && member.role !== "admin" ? { used: await searchesThisMonth(email), allowance: Number.isFinite((await allowanceFor(email)).searches) ? (await allowanceFor(email)).searches : null } : null,
        // Verified creators: the house, Discovery Pro, the Pro plan, or its own $10 add-on.
        verifiedLocked: getSessionEmail(req) ? !(await verifiedOpenTo(String(getSessionEmail(req)))) : false,
        // On the Pro plan: Discovery Pro and Verified creators come with it.
        withProPlan: getSessionEmail(req) ? await onProPlan(String(getSessionEmail(req))) : false,
        lookups: member && member.role !== "admin" ? { used: await lookupsThisMonth(email), allowance: (await allowanceFor(email)).lookups } : null,
        // Signed in to the admin too: they can spend credits on filling a page.
        isAdmin: !!adminEmail,
        // On the free plan as a creator: Discovery shows an upgrade screen instead.
        // Judged on the member account they're signed in as (an admin testing a free account sees what it sees).
        locked: getSessionEmail(req) ? !(await discoveryOpenTo(String(getSessionEmail(req)))) : false,
        // Growth (free) creators: their lifetime taste, 3 searches and 3 full profiles; upgrade once either is used up.
        free: getSessionEmail(req) && profile && !(await discoveryOpenTo(String(getSessionEmail(req)))) ? await freeState(String(getSessionEmail(req)).trim().toLowerCase()) : null,
      };
    }),
  );

  /**
   * How many creators match some words, as one number (22 Dec 2026, PM for the year-end infographic). Admin or script key only.
   *   GET /api/admin/discover/count?platform=instagram|tiktok|youtube|x|twitch&words=veteran,military spouse&mode=keywords|ai
   *   → { platform, words, mode, total, creditsLeft?, cached }   (no names, handles or pictures: see server/discoveryCount.ts)
   * Asks the index for one result and keeps only the total. Cached 7 days per request. This route may spend at most 3 credits, ever.
   */
  app.get("/api/admin/discover/count", (req, res) =>
    send(res, async () => {
      if (!getAdminEmail(req) && !(await adminKeyOk(req))) throw new HttpError(403, "Only an admin can spend credits on this.");
      res.setHeader("Cache-Control", "no-store");
      try {
        const r = parseCountReq(req.query as Record<string, unknown>);
        return await runCount(r, {
          spent: async () => Number(await storage.getSetting(COUNT_SPENT_KEY)) || 0,
          addSpent: async (n) => { await storage.setSetting(COUNT_SPENT_KEY, String(Math.round(((Number(await storage.getSetting(COUNT_SPENT_KEY)) || 0) + n) * 1000) / 1000)); },
          cachedAnswer: async (k) => {
            const [row] = await db.select().from(discoveryCache).where(eq(discoveryCache.key, k));
            if (!row || Date.now() - Date.parse(row.createdAt) >= COUNT_CACHE_MS) return null;
            try { return JSON.parse(row.payload); } catch { return null; }
          },
          saveAnswer: async (k, a) => {
            const payload = JSON.stringify(a); const createdAt = new Date().toISOString();
            await db.insert(discoveryCache).values({ key: k, payload, createdAt }).onConflictDoUpdate({ target: discoveryCache.key, set: { payload, createdAt } });
          },
          search: (body) => ic("/discovery/", body),
          estimate: priceOf("/discovery/", { paging: { limit: 1 } }),
          balance: async () => creditsOf(await credits()),
        });
      } catch (e) {
        if (e instanceof CountError) throw new HttpError(e.status, e.message);
        throw e;
      }
    }),
  );

  /**
   * The index's FREE niche labels (0 credits), to see whether it has a military, veteran or military-spouse niche.
   *   GET /api/admin/discover/niches?platform=instagram|tiktok|youtube&level=niche|sub-niche&search=&offset=
   *   → { platform, level, search, items, militaryMatches }   labels only
   */
  app.get("/api/admin/discover/niches", (req, res) =>
    send(res, async () => {
      if (!getAdminEmail(req) && !(await adminKeyOk(req))) throw new HttpError(403, "Admins only.");
      res.setHeader("Cache-Control", "no-store");
      const platform = ["instagram", "tiktok", "youtube"].includes(String(req.query.platform)) ? String(req.query.platform) : "instagram";
      const level = req.query.level === "sub-niche" ? "sub-niche" : "niche";
      const search = String(req.query.search ?? "").trim().slice(0, 60);
      const offset = Math.max(0, Math.floor(Number(req.query.offset) || 0));
      const qs = new URLSearchParams({ platform, ...(search ? { search } : {}), ...(offset ? { offset: String(offset) } : {}) });
      const r = await fetch(`${BASE}/discovery/classifier/${level}/?${qs}`, { headers: { authorization: `Bearer ${key()}` } });
      const text = await r.text();
      if (!r.ok) throw new HttpError(502, `The index's niche list answered ${r.status}.`);
      let json: unknown = null;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { platform, level, search, offset, ...nichesOf(json) };
    }),
  );

  /** The owner sets Discovery's daily credit cap (credits are scarce). */
  app.post("/api/admin/discover/cap", (req, res) =>
    send(res, async () => {
      if (!getAdminEmail(req) || !(await storage.isAdminEmail(getAdminEmail(req)!))) throw new HttpError(401, "Admins only.");
      const cap = Math.max(0.5, Math.min(200, Number(req.body?.cap) || 8));
      await storage.setSetting("ic_daily_cap", String(cap));
      return { ...(await icSpending()), cap };
    }),
  );

  /** Let brands find me (7 Oct): a member's say-so to appear to brands in Discovery. Off until they turn it on. */
  app.put("/api/host/open-to-brands", requireHostSession, (req, res) =>
    send(res, async () => {
      const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
      const profile = await storage.getProfileByEmail(email);
      if (!profile) throw new HttpError(400, "Finish your profile first.");
      const on = req.body?.on === true;
      await db.update(podcasterProfiles).set({ openToBrands: on }).where(eq(podcasterProfiles.id, profile.id));
      return { on };
    }),
  );

  /** Add Discovery to the signed-in account. Free. */
  app.post("/api/discover/join", requireHostSession, (req, res) =>
    send(res, async () => {
      const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
      const role = ["brand", "podcaster", "event", "agency", "other"].includes(String(req.body?.role)) ? String(req.body.role) : "other";
      const orgName = String(req.body?.orgName ?? "").trim().slice(0, 120);
      const source = String(req.body?.source ?? "").replace(/[^a-z0-9-]/gi, "").slice(0, 40);
      await db
        .insert(discoveryMembers)
        .values({ email, role, orgName, source, createdAt: new Date().toISOString() })
        .onConflictDoUpdate({ target: discoveryMembers.email, set: { role, orgName } });
      // A brand, agency or organizer gets an organization of its own: the team's home for lists and requests.
      const kind = ({ brand: "brand", agency: "agency", event: "organizer" } as Record<string, string>)[role];
      const org = kind && orgName ? await ensureOrg(email, kind, orgName, String(req.body?.website ?? "")) : null;
      return { ok: true, orgId: org?.id ?? 0 };
    }),
  );

  /** A visit, by where it came from. One per page load; nothing personal kept. */
  app.post("/api/discover/visit", (req, res) =>
    send(res, async () => {
      const source = String(req.body?.source ?? "").replace(/[^a-z0-9-]/gi, "").slice(0, 40) || "direct";
      await db.insert(discoveryVisits).values({ source, createdAt: new Date().toISOString() });
      return { ok: true };
    }),
  );

  /** For the admin: visits and new accounts by source, members by role. */
  app.get("/api/admin/discover/stats", (req, res) =>
    send(res, async () => {
      if (!getAdminEmail(req) && !(await adminKeyOk(req))) throw new HttpError(401, "Admins only.");
      const visits = await db.select().from(discoveryVisits);
      const members = await db.select().from(discoveryMembers);
      const bySource: Record<string, { visits: number; joins: number }> = {};
      for (const v of visits) (bySource[v.source] ??= { visits: 0, joins: 0 }).visits++;
      for (const m of members) (bySource[m.source || "direct"] ??= { visits: 0, joins: 0 }).joins++;
      const byRole: Record<string, number> = {};
      for (const m of members) byRole[m.role] = (byRole[m.role] ?? 0) + 1;
      // Who's searching (9 Oct): the latest searches, and the people who search most.
      const searches = await db.select().from(discoverySearches).orderBy(desc(discoverySearches.id)).limit(500);
      const byWho: Record<string, { n: number; last: string }> = {};
      for (const s of searches) { const w = (byWho[s.who] ??= { n: 0, last: s.createdAt }); w.n++; if (s.createdAt > w.last) w.last = s.createdAt; }
      return {
        visits: visits.length, members: members.length, bySource, byRole,
        recent: members.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10).map((m) => ({ email: m.email, role: m.role, orgName: m.orgName, source: m.source, createdAt: m.createdAt })),
        searches: searches.slice(0, 60).map((s) => ({ who: s.who, kind: s.kind, mode: s.mode, q: s.q, platform: s.platform, results: s.results, at: s.createdAt })),
        searchers: Object.entries(byWho).map(([who, v]) => ({ who, n: v.n, last: v.last })).sort((a, b) => b.n - a.n).slice(0, 20),
        searchCount: searches.length,
      };
    }),
  );

  /**
   * Fill in the lineup: for each podcaster, the strongest handle we know
   * (their audience figures, or Influencers Club's look-up by their email),
   * then that handle's analytics, cached where the profile drawer reads it.
   * Admin-only; spends credits once per podcaster.
   */
  app.post("/api/admin/discover/enrich-verified", (req, res) =>
    send(res, async () => {
      if (!getAdminEmail(req) && !(await adminKeyOk(req))) throw new HttpError(401, "Admins only.");
      const ev = await storage.getFeaturedEvent();
      const only = Number(req.body?.signupId) || 0;
      const signups = (await storage.listSignups(ev.id)).filter((s) => s.status !== "cancelled" && !HOUSE_SIGNUPS.has(s.email.trim().toLowerCase()) && (!only || s.id === only));
      const metrics = await db.select().from(socialMetrics);
      const out: { signupId: number; host: string; platform?: string; handle?: string; reach?: number; quality?: number | null; error?: string }[] = [];
      for (const s of signups) {
        const email = s.email.trim().toLowerCase();
        try {
          const mine = metrics.filter((m) => m.email.trim().toLowerCase() === email && (m.followers ?? 0) > 0);
          const reach = mine.reduce((n, m) => n + (m.followers ?? 0), 0);
          let pick0 = mine.filter((m) => (PLATFORMS as readonly string[]).includes(m.platform === "x" ? "twitter" : m.platform)).sort((a, b) => (b.followers ?? 0) - (a.followers ?? 0))[0];
          let platform = pick0 ? (pick0.platform === "x" ? "twitter" : pick0.platform) : "";
          let handle = pick0?.handle ?? "";
          let followers = pick0?.followers ?? 0;
          // An admin who found the account by hand says so, and that wins.
          if (only && req.body?.handle) {
            platform = asPlatform(req.body.platform);
            handle = String(req.body.handle).replace(/^@/, "").trim();
            const acct = await rawAccount(platform, handle).catch(() => null);
            followers = num(acct?.follower_count ?? acct?.subscriber_count) ?? 0;
          }
          if (!handle) {
            // Accounts they connected themselves: trustworthy, and free.
            const prof = await storage.getProfileByEmail(email);
            let connected: { platform: string; username: string; followers?: number }[] = [];
            try {
              connected = JSON.parse(s.socialAccounts || prof?.socialAccounts || "[]");
            } catch {
              /* none */
            }
            const c0 = connected
              .map((c) => ({ ...c, platform: c.platform === "x" ? "twitter" : c.platform }))
              .filter((c) => (PLATFORMS as readonly string[]).includes(c.platform) && c.username)
              .sort((a, b) => (b.followers ?? 0) - (a.followers ?? 0))[0];
            if (c0) {
              platform = c0.platform;
              handle = c0.username;
              followers = c0.followers ?? 0;
            }
          }
          if (!handle) {
            // Nothing on file: ask the index who owns this email (0.05 credits).
            const r = await ic("/creators/enrich/email/", { email }).catch(() => null);
            const res0 = r?.result ?? {};
            // An email can belong to someone else's account (a manager, a
            // partner). Keep the match only when the handle plainly belongs to
            // this person or their show.
            const tokens = `${s.hostName} ${s.podcastName}`.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter((t) => t.length >= 4 && !["podcast", "show", "with", "the", "radio", "network"].includes(t));
            const owns = res0?.username && tokens.some((t) => String(res0.username).toLowerCase().includes(t));
            if (owns && (PLATFORMS as readonly string[]).includes(String(res0.platform))) {
              platform = String(res0.platform);
              handle = String(res0.username);
              followers = num(pick(res0, "followers", "follower_count")) ?? 0;
            }
          }
          if (!handle) {
            out.push({ signupId: s.id, host: s.hostName, error: "no social account found" });
            continue;
          }
          const a = await cached(`analytics:${platform}:${handle.toLowerCase()}`, 30 * DAY, async () => normalizeAnalytics(platform, handle, await ic("/creators/enrich/handle/analytics/", { handle, platform, include_lookalikes: false })));
          const engagement = followers && a.likesMedian != null ? Math.round((((a.likesMedian ?? 0) + (a.commentsMedian ?? 0)) / followers) * 10000) / 100 : null;
          const payload = { platform, handle, reach: Math.max(reach, followers), engagement, quality: a.audience?.credibility ?? null };
          const createdAt = new Date().toISOString();
          await db.insert(discoveryCache).values({ key: `verified:${s.id}`, payload: JSON.stringify(payload), createdAt }).onConflictDoUpdate({ target: discoveryCache.key, set: { payload: JSON.stringify(payload), createdAt } });
          out.push({ signupId: s.id, host: s.hostName, platform, handle, reach: payload.reach, quality: payload.quality });
        } catch (err: any) {
          out.push({ signupId: s.id, host: s.hostName, error: String(err?.message ?? err).slice(0, 120) });
        }
      }
      return out;
    }),
  );

  /** Ask us to put you in touch with a verified creator. We make the introduction. */
  app.post("/api/discover/intro", (req, res) =>
    send(res, async () => {
      const { email } = await requireMember(req);
      const signupId = Number(req.body?.signupId) || 0;
      const profileId = Number(req.body?.profileId) || 0;
      const kind = ["email", "phone", "intro"].includes(String(req.body?.kind)) ? String(req.body.kind) : "intro";
      if (!signupId && !profileId) throw new HttpError(400, "Which creator?");
      let who = "";
      if (profileId) {
        // Only someone who said yes to brands can be asked for this way.
        const [p] = await db.select().from(podcasterProfiles).where(and(eq(podcasterProfiles.id, profileId), eq(podcasterProfiles.openToBrands, true)));
        if (!p) throw new HttpError(404, "That creator isn't taking requests right now.");
        who = p.hostName;
      } else {
        who = (await storage.listSignups((await storage.getFeaturedEvent()).id)).find((s) => s.id === signupId)?.hostName ?? "";
      }
      await db.insert(discoveryIntros).values({ requester: email, signupId, profileId, kind, note: String(req.body?.note ?? "").slice(0, 500), createdAt: new Date().toISOString() });
      // Someone has to make the introduction: tell the team.
      const org = (await orgsOf(email)).find((o) => o.kind !== "organizer");
      await slackNote(`:handshake: ${org ? `${org.name} (${email})` : email} asked for an introduction to ${who || "a creator"} (${kind}).`, { label: "Open Discovery intros", url: "https://www.militaryvoices.io/admin/discovery" }).catch(() => {});
      return { ok: true };
    }),
  );
  app.get("/api/admin/discover/intros", (req, res) =>
    send(res, async () => {
      if (!getAdminEmail(req) && !(await adminKeyOk(req))) throw new HttpError(401, "Admins only.");
      const rows = await db.select().from(discoveryIntros).orderBy(desc(discoveryIntros.createdAt));
      const ev = await storage.getFeaturedEvent();
      const signups = await storage.listSignups(ev.id);
      return rows.map((r) => ({ ...r, host: signups.find((s) => s.id === r.signupId)?.hostName ?? "", show: signups.find((s) => s.id === r.signupId)?.podcastName ?? "" }));
    }),
  );

  /** Our own lineup: verified MilitaryVoices creators. Public and free. */
  app.get("/api/discover/verified", (_req, res) =>
    send(res, async () => {
      res.set("Cache-Control", "public, max-age=300");
      return withExtras((await verifiedCreators()).map(({ match: _m, ...c }) => c));
    }),
  );

  /** The search: our verified creators that match, then the index. */
  app.post("/api/discover/search", (req, res) =>
    send(res, async () => {
      // No account yet: a taste. The first page only, the top five shown in
      // full (the rest arrive greyed out behind "Create a free account"), and a
      // few fresh searches a day per visitor — a repeat of any search is free
      // from the cache, so the cap only bites on new questions.
      let preview = false;
      let freeEmail = "";
      try {
        const m = await requireMember(req, { free: true });
        if (m.free) freeEmail = m.email;
        // A new search (page 0) counts against the month's searches, unless it is the house's or an admin's.
        else if (m.member.role !== "admin" && (Number(req.body?.page) || 0) === 0) {
          const lim = (await allowanceFor(m.email)).searches;
          if (Number.isFinite(lim) && (await searchesThisMonth(m.email)) >= lim) throw new HttpError(402, `You've used this month's ${lim} searches. Discovery Pro has ${ADDONS.discovery.searches} a month.`);
        }
      } catch (err) {
        if (err instanceof HttpError && err.status === 402 && /searches/.test(err.message)) throw err;
        if (err instanceof HttpError && err.extra?.upgrade) throw err;
        preview = true;
        if ((Number(req.body?.page) || 0) > 0) throw new HttpError(403, "Create a free account to see more.");
      }
      const platform = asPlatform(req.body?.platform);
      const q = String(req.body?.q ?? "").trim().slice(0, 200);
      // One branch or several ("Army,Navy"): a search for any of them.
      const branches = String(req.body?.branch ?? "").split(",").map((b) => b.trim()).filter(Boolean).slice(0, 7);
      const branch = branches.join(" ");
      const page = Math.max(0, Math.min(40, Number(req.body?.page) || 0));
      const minF = num(req.body?.minFollowers);
      const maxF = num(req.body?.maxFollowers);
      const sortBy = ["relevancy", "engagement_rate", "number_of_followers", "growth_rate"].includes(String(req.body?.sort)) ? String(req.body.sort) : "relevancy";

      // The brief, in plain English. The community is always part of it:
      // this is a military and veteran index, not a general one.
      const military = /\b(military|veteran|vet|army|navy|marine|usmc|air force|coast guard|space force|spouse|milspouse|service ?member|soldier|sailor|airman)\b/i.test(`${q} ${branch}`);
      const brief = [
        branches.length ? branches.map((b) => (b === "Military spouse" ? "military spouse" : `${b} veteran`)).join(" or ") : "",
        q,
        military ? "" : "in the US military and veteran community",
      ]
        .filter(Boolean)
        .join(" ")
        .trim() || "US military veterans and military spouses";
      const filters: Record<string, unknown> = readFilters(req.body?.filters);
      if (minF != null || maxF != null) filters.number_of_followers = { ...(minF != null ? { min: minF } : {}), ...(maxF != null ? { max: maxF } : {}) };
      // Keywords mode: the words themselves, matched in the bio, any of them.
      // No AI brief, so nothing is reinterpreted; the branch chip adds its word.
      const mode = req.body?.mode === "keywords" ? "keywords" : "ai";
      if (mode === "keywords") {
        const words = q.split(/,|\bor\b|\n/i).map((w) => w.trim()).filter((w) => w.length > 1).slice(0, 10);
        for (const b of branches) words.push(b === "Military spouse" ? "military spouse" : b.toLowerCase());
        if (!words.length) throw new HttpError(400, "Type a word or two to find in creators' bios.");
        filters.keywords_in_bio = Array.from(new Set([...(Array.isArray(filters.keywords_in_bio) ? (filters.keywords_in_bio as string[]) : []), ...words]));
      }
      const body = { platform, ...(mode === "ai" ? { nlp_search: brief } : {}), paging: { limit: PAGE_SIZE, page }, sort: { sort_by: sortBy, sort_order: "desc" }, filters };

      // Growth: three different searches for life. The same search again, or its next page, is free.
      const freeKey = freeEmail ? `fsearch:${freeEmail}:${hash({ ...body, paging: { limit: PAGE_SIZE } })}` : "";
      const freeKnown = freeKey ? (await db.select({ k: discoveryCache.key }).from(discoveryCache).where(eq(discoveryCache.key, freeKey))).length > 0 : false;
      if (freeKey && !freeKnown) {
        const st = await freeState(freeEmail);
        if (st.searches.left <= 0) throw upgrade(`You've used your ${FREE_TASTE.searches} free searches. Upgrade to keep searching.`, st);
      }
      // A week: the same search by anyone this week costs nothing. Pictures
      // are kept by us, so an old answer never shows a broken face.
      if (preview) {
        const known = await db.select().from(discoveryCache).where(eq(discoveryCache.key, `search:${hash(body)}`));
        if (!known.length) {
          const ip = (String(req.headers["x-forwarded-for"] || "").split(",")[0] || req.ip || "?").trim();
          const key = `preview:${ip}:${new Date().toISOString().slice(0, 10)}`;
          const [row] = await db.select().from(discoveryCache).where(eq(discoveryCache.key, key));
          const used = row ? Number(row.payload) || 0 : 0;
          if (used >= 5) throw new HttpError(403, "Create a free account to keep searching.");
          await db.insert(discoveryCache).values({ key, payload: String(used + 1), createdAt: new Date().toISOString() })
            .onConflictDoUpdate({ target: discoveryCache.key, set: { payload: String(used + 1) } });
        }
      }
      // If the index can't answer (down, or out of credits), our own creators still show.
      let indexError = "";
      const found = await cached(`search:${hash(body)}`, 7 * DAY, async () => {
        const r = await ic("/discovery/", body);
        const accounts = (r?.accounts ?? []).map((a: any) => toCard(platform, a));
        keepPictures(accounts);
        return { total: num(r?.total) ?? 0, accounts, understood: r?.nlp_search ?? null, applied: r?.applied_filters ?? null };
      }).catch((e: Error) => {
        indexError = e.message;
        console.error("Discovery index failed:", e.message);
        return { total: 0, accounts: [] as CreatorCard[], understood: null, applied: null };
      });
      const plain = found.accounts.map(({ rawPicture: _r, ...c }: CreatorCard) => c);
      // A visitor's greyed rows don't get the extra read: they can't see it.
      found.accounts = await withExtras(preview ? [...(await withBasics(plain.slice(0, 5))), ...plain.slice(5)] : await withBasics(plain));

      // Ours first, on the first page, when the words match.
      let verified: CreatorCard[] = [];
      if (page === 0) {
        // Every meaningful word has to match, so "veteran fitness coaches" doesn't
        // pull in every veteran podcaster on the lineup. Plurals fold to singular.
        const stop = new Set(["the", "and", "with", "for", "who", "that", "creators", "creator", "followers", "veteran", "veterans", "military", "vets", "about", "talk"]);
        const words = `${q}`.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !stop.has(w)).map((w) => w.replace(/s$/, ""));
        verified = [...(await verifiedCreators()), ...(await openToBrandsCreators())]
          .filter((c) => (!branches.length || branches.some((b) => c.branch.toLowerCase() === b.toLowerCase())) && words.every((w) => c.match.includes(w)))
          .slice(0, 12)
          .map(({ match: _m, ...c }) => c);
        verified = await withExtras(verified);
      }
      if (mode === "keywords") verified = [];
      if (page === 0) void logSearch(req, "creators", mode, q || branch, platform, (found.total || 0) + verified.length);
      if (indexError && !verified.length) throw new HttpError(502, indexError);
      if (freeKey && !freeKnown) await db.insert(discoveryCache).values({ key: freeKey, payload: "1", createdAt: new Date().toISOString() }).onConflictDoNothing();
      const free = freeEmail ? await freeState(freeEmail) : null;
      return { ...(free ? { free } : {}), brief: mode === "keywords" ? `bio mentions ${(filters.keywords_in_bio as string[]).join(" or ")}` : brief, mode, platform, page, pageSize: PAGE_SIZE, total: found.total, results: found.accounts, verified, understood: found.understood, preview, indexError: indexError ? "The wider creator index isn't answering right now, so these are only creators on MilitaryVoices." : "" };
    }),
  );

  /** A creator's analytics: growth, engagement, income, hashtags, past sponsors. */
  app.get("/api/discover/creator", (req, res) =>
    send(res, async () => {
      const platform = asPlatform(req.query.platform);
      const handle = String(req.query.handle ?? "").replace(/^@/, "").trim().slice(0, 100);
      if (!handle) throw new HttpError(400, "Which creator?");
      // A lineup podcaster's own profile opens for anyone — that's what their
      // Share link is for — but only from what we already hold: a visitor never
      // spends a credit. Everything else needs Discovery.
      let payRef = "";
      let paidEmail = "";
      let freeEmail = "";
      try {
        const m = await requireMember(req, { free: true });
        if (m.free) {
          // Growth: three different full profiles for life; one they've opened before is free to see again.
          freeEmail = m.email;
          const subject = `${platform}:${handle.toLowerCase()}`;
          const [seen] = await db.select({ id: discoveryLookups.id }).from(discoveryLookups).where(and(eq(discoveryLookups.email, m.email), eq(discoveryLookups.kind, "profile"), eq(discoveryLookups.subject, subject))).limit(1);
          if (!seen) {
            const st = await freeState(m.email);
            if (st.lookups.left <= 0) throw upgrade(`You've used your ${FREE_TASTE.lookups} free full profiles. Upgrade to see more.`, st);
            await db.insert(discoveryLookups).values({ email: m.email, kind: "profile", subject, createdAt: new Date().toISOString() });
          }
        } else if (m.member.role !== "admin") {
          const lim = (await allowanceFor(m.email)).lookups;
          const held = await isFresh(`analytics:${platform}:${handle.toLowerCase()}`, 30 * DAY);
          if (!held) {
            const ref = `profile:${m.email}:${platform}:${handle.toLowerCase()}`;
            const [paid] = await db.select({ id: postifyTokens.id }).from(postifyTokens).where(eq(postifyTokens.ref, ref)).limit(1);
            if (!paid) {
              if ((await lookupsThisMonth(m.email)) < lim) {
                await db.insert(discoveryLookups).values({ email: m.email, kind: "profile", subject: `${platform}:${handle.toLowerCase()}`, createdAt: new Date().toISOString() });
              } else if ((await storage.tokenBalance(m.email)) >= PROFILE_CREDITS) {
                // Past the month's profiles: one credit, taken once we have the profile to show; theirs to see again free.
                payRef = ref;
                paidEmail = m.email;
              } else {
                await outOfCredits(m.email);
                throw new HttpError(402, `You've used this month's ${lim} full profiles. Each one after that is ${PROFILE_CREDITS} credit, and you're out of credits. Discovery Pro has ${ADDONS.discovery.lookups} a month.`, OUT_OF_CREDITS);
              }
            }
          }
        }
      } catch (err) {
        if (err instanceof HttpError && err.status === 402 && /full profiles/.test(err.message)) throw err;
        if (err instanceof HttpError && err.extra?.upgrade && freeEmail) throw err;
        const ours = (await verifiedCreators()).some((c) => c.platform === platform && c.handle.toLowerCase() === handle.toLowerCase()) || (await inSample(platform, handle));
        const held = ours && (await db.select().from(discoveryCache).where(eq(discoveryCache.key, `analytics:${platform}:${handle.toLowerCase()}`))).length > 0;
        if (!held) throw err;
      }
      if (payRef) {
        const out = await loadCreator(platform, handle, req);
        // Locked with the balance check (storage.spendTokens): two at once can't take it below zero.
        const r = await storage.spendTokens({ email: paidEmail, credits: PROFILE_CREDITS, reason: `Full profile: @${handle} (${platform})`, ref: payRef });
        if (r.result === "no") {
          await outOfCredits(paidEmail);
          throw new HttpError(402, `You're out of credits for full profiles. Each one is ${PROFILE_CREDITS} credit.`, OUT_OF_CREDITS);
        }
        if (r.balance <= 0) await outOfCredits(paidEmail);
        return out;
      }
      if (freeEmail) return { ...(await loadCreator(platform, handle, req) as Record<string, unknown>), free: await freeState(freeEmail) };
      return loadCreator(platform, handle, req);
    }),
  );

  /**
   * A podcaster's own analytics, for their dashboard: the account we matched
   * them to on the lineup (or their biggest connected one), read once and kept
   * for a month.
   */
  app.get("/api/host/my-analytics", (req, res) =>
    send(res, async () => {
      const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
      if (!email) throw new HttpError(401, "Sign in to see your analytics.");
      // ?peek=1, for the dashboard card: only what we already hold (the 30-day analytics row), never an index read
      // (Andrew, 23 Nov: "No IC read when the dashboard loads"). The full read runs when they open their own profile.
      if (req.query.peek === "1") return myDiscoveryPeek(email);
      const { platform, handle, card } = await myHandle(email);
      if (!handle) return { none: true };
      const loaded = await loadCreator(asPlatform(platform), handle, req);
      return { platform, handle, card: card ?? null, ...loaded };
    }),
  );

  async function loadCreator(platform: Platform, handle: string, req: Request) {
    {
      const [fullOrErr, account] = await Promise.all([
        (async () => cached(`analytics:${platform}:${handle.toLowerCase()}`, (await inSample(platform, handle)) ? 3650 * DAY : 30 * DAY, async () => {
          const r = await ic("/creators/enrich/handle/analytics/", { handle, platform, include_lookalikes: false });
          return normalizeAnalytics(platform, handle, r);
        }))().catch((e: unknown) => e as Error),
        // The account and its latest posts: cheap, and it fills the recent-posts section.
        rawAccount(platform, handle).catch(() => null),
      ]);
      // The full read can fail on the index's side (big accounts time out there).
      // Show what the account read gives — who they are, their posts, how often
      // they post — and say the audience is still to come, rather than a dead end.
      if (fullOrErr instanceof Error) {
        if (!account) throw fullOrErr;
        return { partial: fullOrErr.message, fetchedAt: new Date().toISOString(), profile: buildProfile(platform, handle, {}, account, new Date().toISOString()) };
      }
      const full = fullOrErr;
      // The raw answers stay in the cache for correcting the readers; admins can see them.
      const { raw, ...rest } = full;
      const profile = buildProfile(platform, handle, raw, account, full.fetchedAt);
      return req.query.raw === "1" && (await storage.isAdminEmail(String(getSessionEmail(req) ?? ""))) ? { ...full, profile, account } : { ...rest, profile };
    }
  }

  /** Creators like this one. */
  app.get("/api/discover/similar", (req, res) =>
    send(res, async () => {
      await requireMember(req);
      const platform = asPlatform(req.query.platform);
      const handle = String(req.query.handle ?? "").replace(/^@/, "").trim().slice(0, 100);
      if (!handle) throw new HttpError(400, "Which creator?");
      // The profile's "Similar creators" reads 12; the Lookalikes search reads pages of 24 (0.01 credits a creator).
      const limit = req.query.limit === "24" ? 24 : 12;
      const page = limit === 24 ? Math.min(4, Math.max(0, Math.floor(Number(req.query.page) || 0))) : 0;
      const key = limit === 12 ? `similar:${platform}:${handle.toLowerCase()}` : `similar:${platform}:${handle.toLowerCase()}:24:p${page}`;
      const list = await cached(key, 30 * DAY, async () => {
        const r = await ic("/discovery/creators/similar/", { platform, filter_key: "username", filter_value: handle, paging: { limit, page } });
        const cards = (r?.accounts ?? []).map((a: any) => toCard(platform, a));
        keepPictures(cards);
        return cards;
      });
      return list.map(({ rawPicture: _r, ...c }: CreatorCard) => c);
    }),
  );

  /** A creator's email and phone. Counted against the member's monthly allowance. */
  app.post("/api/discover/reveal", (req, res) =>
    send(res, async () => {
      const { email } = await requireMember(req);
      const platform = asPlatform(req.body?.platform);
      const handle = String(req.body?.handle ?? "").replace(/^@/, "").trim().slice(0, 100);
      if (!handle) throw new HttpError(400, "Which creator?");
      // Already revealed by this member: free to see again.
      const [again] = await db
        .select({ id: discoveryReveals.id })
        .from(discoveryReveals)
        .where(and(eq(discoveryReveals.email, email), eq(discoveryReveals.platform, platform), eq(discoveryReveals.handle, handle.toLowerCase())));
      // Each new contact costs us, so it comes from the month's allowance (10 free, 100 with
      // Discovery Pro) and, once that's used, from their credits: one a contact.
      let byCredit = false;
      // One paid for with a credit is theirs to see again, free, like any other.
      const [paid] = again ? [] : await db.select({ id: postifyTokens.id }).from(postifyTokens).where(eq(postifyTokens.ref, `reveal:${email}:${platform}:${handle.toLowerCase()}`)).limit(1);
      // Our own team has no limit (9 Oct): an admin's contacts never come out of an allowance.
      if (!again && !paid && !getAdminEmail(req)) {
        const used = await revealsThisMonth(email);
        const { reveals, pro } = await allowanceFor(email);
        if (used >= reveals) {
          if ((await storage.tokenBalance(email)) >= REVEAL_CREDITS) byCredit = true;
          else {
            await outOfCredits(email);
            throw new HttpError(402, pro ? `You've used your ${reveals} contacts this month. Each one after that is ${REVEAL_CREDITS} credit, and you're out of credits.` : `You've used your ${reveals} free contacts this month. Discovery Pro gives you ${ADDONS.discovery.reveals} a month, or use credits (${REVEAL_CREDITS} a contact).`, OUT_OF_CREDITS);
          }
        }
      }
      const contact = await cached(`contact:${platform}:${handle.toLowerCase()}`, 3650 * DAY, async () => {
        const r = await ic("/creators/enrich/handle/profile/", { handle, platform, email_required: "preferred" });
        const res0 = r?.result ?? r ?? {};
        return {
          email: pick(res0, "email", "emails.0", `${platform}.email`) ?? null,
          phone: pick(res0, "contact_phone_number", `${platform}.contact_phone_number`) ?? null,
          location: pick(res0, "location", "country") ?? null,
          website: pick(res0, "website", `${platform}.external_url`, `${platform}.website`) ?? null,
        };
      });
      // Only charged when we find one to show them (the help page says so): no email and no phone, nothing taken.
      const found = Boolean(contact?.email || contact?.phone);
      if (!again && !paid && found) {
        // Past the allowance: the credit comes off only once we have the contact to show.
        if (byCredit) {
          const r = await storage.spendTokens({ email, credits: REVEAL_CREDITS, reason: `Contact: @${handle} (${platform})`, ref: `reveal:${email}:${platform}:${handle.toLowerCase()}` });
          if (r.result === "no") {
            await outOfCredits(email);
            throw new HttpError(402, `You're out of credits for contacts. Each one is ${REVEAL_CREDITS} credit.`, OUT_OF_CREDITS);
          }
          if (r.balance <= 0) await outOfCredits(email);
        } else await db.insert(discoveryReveals).values({ email, platform, handle: handle.toLowerCase(), createdAt: new Date().toISOString() });
      }
      return { ...contact, byCredit: byCredit && found, credits: await storage.tokenBalance(email), reveals: { used: await revealsThisMonth(email), allowance: (await allowanceFor(email)).reveals } };
    }),
  );

  // ---- Saved lists ---------------------------------------------------------
  app.get("/api/discover/lists", (req, res) =>
    send(res, async () => {
      const { email } = await requireMember(req);
      const lists = await db.select().from(discoveryLists).where(await listsOf(email)).orderBy(desc(discoveryLists.createdAt));
      const items = lists.length ? await db.select().from(discoveryListItems).where(inArray(discoveryListItems.listId, lists.map((l) => l.id))) : [];
      return lists.map((l) => ({
        ...l,
        items: items.filter((i) => i.listId === l.id).map((i) => ({ ...i, snapshot: JSON.parse(i.snapshot || "{}") })),
      }));
    }),
  );
  app.post("/api/discover/lists", (req, res) =>
    send(res, async () => {
      const { email } = await requireMember(req);
      const name = String(req.body?.name ?? "").trim().slice(0, 80) || "My list";
      // Made while on a brand's or agency's team: the whole team shares it.
      const team = (await orgsOf(email)).find((o) => o.kind !== "organizer") ?? (await orgsOf(email))[0];
      const [row] = await db.insert(discoveryLists).values({ email, name, orgId: team?.id ?? 0, createdAt: new Date().toISOString() }).returning();
      return row;
    }),
  );
  app.delete("/api/discover/lists/:id", (req, res) =>
    send(res, async () => {
      const { email } = await requireMember(req);
      const id = Number(req.params.id);
      const [l] = await db.select().from(discoveryLists).where(and(eq(discoveryLists.id, id), await listsOf(email)));
      if (!l) throw new HttpError(404, "No such list.");
      await db.delete(discoveryListItems).where(eq(discoveryListItems.listId, id));
      await db.delete(discoveryLists).where(eq(discoveryLists.id, id));
      return { ok: true };
    }),
  );
  app.post("/api/discover/lists/:id/items", (req, res) =>
    send(res, async () => {
      const { email } = await requireMember(req);
      const id = Number(req.params.id);
      const [l] = await db.select().from(discoveryLists).where(and(eq(discoveryLists.id, id), await listsOf(email)));
      if (!l) throw new HttpError(404, "No such list.");
      const card = req.body?.card as CreatorCard | undefined;
      if (!card?.handle && !card?.signupId && !card?.profileId) throw new HttpError(400, "Which creator?");
      // One of ours with no social handle is saved by their booking, or (a member open to brands) their profile.
      const platform = card.handle ? String(card.platform || "instagram") : "militaryvoice";
      // A Listen Notes guest's id is case-sensitive (their name, encoded): kept as it is.
      const handle = card.handle ? (/^(ln|ps):/.test(String(card.handle)) ? String(card.handle).slice(0, 200) : String(card.handle).toLowerCase()) : card.signupId ? `signup-${card.signupId}` : `member-${card.profileId}`;
      const existing = await db.select().from(discoveryListItems).where(and(eq(discoveryListItems.listId, id), eq(discoveryListItems.platform, platform), eq(discoveryListItems.handle, handle)));
      if (existing.length) return existing[0];
      const [row] = await db
        .insert(discoveryListItems)
        .values({ listId: id, platform, handle, snapshot: JSON.stringify(card).slice(0, 4000), note: "", createdAt: new Date().toISOString() })
        .returning();
      return row;
    }),
  );
  app.delete("/api/discover/lists/:id/items/:itemId", (req, res) =>
    send(res, async () => {
      const { email } = await requireMember(req);
      const [l] = await db.select().from(discoveryLists).where(and(eq(discoveryLists.id, Number(req.params.id)), await listsOf(email)));
      if (!l) throw new HttpError(404, "No such list.");
      await db.delete(discoveryListItems).where(and(eq(discoveryListItems.id, Number(req.params.itemId)), eq(discoveryListItems.listId, l.id)));
      return { ok: true };
    }),
  );

  // ---- Enrich: a handle, a profile link, an email, or a whole list of them --------
  //      The client sends ten at a time and draws a progress bar between
  //      batches, so a 500-row sheet never rides on one long request. Answers we
  //      already hold are free and don't count; only a fresh read is paid for.
  app.post("/api/discover/enrich", (req, res) =>
    send(res, async () => {
      const { email: who, member } = await requireMember(req);
      const items = (Array.isArray(req.body?.items) ? req.body.items : []).map((x: unknown) => String(x ?? "")).slice(0, ENRICH_BATCH);
      const fallback = asPlatform(req.body?.platform);
      const unlimited = member.role === "admin";
      let used = unlimited ? 0 : await lookupsThisMonth(who);
      const perMonth = (await allowanceFor(who)).lookups;
      const lineup = await verifiedCreators().catch(() => []);

      const rows: Record<string, unknown>[] = [];
      // Side by side. The allowance is checked and counted in the same tick
      // as each paid read is decided, so parallel rows can't overspend it.
      await Promise.all(
        items.map(async (input: string, i: number) => {
          const want = parseLookup(input, fallback);
          if (!want) return void (rows[i] = { input, status: "invalid", message: "Not a handle, profile link or email." });
          const subject = want.kind === "email" ? want.email : `${want.platform}:${want.handle.toLowerCase()}`;
          const free = await isFresh(want.kind === "email" ? `email:${want.email}` : `raw:${subject}`, want.kind === "email" ? 365 * DAY : 7 * DAY);
          if (!free && !unlimited) {
            if (used >= perMonth) return void (rows[i] = { input, status: "limit", message: `You've used this month's ${perMonth} look-ups.` });
            used++;
          }
          try {
            let platform = want.kind === "handle" ? want.platform : "";
            let handle = want.kind === "handle" ? want.handle : "";
            if (want.kind === "email") {
              const found = await cached(`email:${want.email}`, 365 * DAY, async () => {
                const r = await ic("/creators/enrich/email/", { email: want.email }).catch((e: any) => {
                  if (e instanceof HttpError && e.status === 400) return null; // "No creator found": nothing charged
                  throw e;
                });
                const x = r?.result ?? null;
                return x?.username ? { platform: String(x.platform ?? ""), handle: String(x.username).replace(/^@/, "") } : null;
              });
              if (!found || !(PLATFORMS as readonly string[]).includes(found.platform)) return void (rows[i] = { input, kind: "email", status: "not_found", message: "No creator account found for this email.", free });
              platform = found.platform;
              handle = found.handle;
            }
            const acct = await rawAccount(platform, handle).catch((e: any) => {
              if (e instanceof HttpError && e.status === 400) return null;
              throw e;
            });
            if (!free && !unlimited) await db.insert(discoveryLookups).values({ email: who, kind: want.kind, subject, createdAt: new Date().toISOString() });
            if (!acct || acct.exists === false || String(acct.exists) === "False") return void (rows[i] = { input, kind: want.kind, status: "not_found", message: `No ${platformName(platform)} account @${handle}.`, free });
            const prof = buildProfile(platform, handle, {}, acct, new Date().toISOString());
            const realHandle = String(acct.username ?? acct.custom_url ?? handle).replace(/^@/, "");
            const rawPicture = String(acct.profile_picture_hd ?? acct.profile_picture ?? "");
            const ours = lineup.find((c) => c.platform === platform && c.handle.toLowerCase() === realHandle.toLowerCase());
            const card: CreatorCard = {
              platform,
              handle: realHandle,
              name: prof.identity.name || realHandle,
              picture: pic(platform, realHandle, rawPicture),
              rawPicture,
              followers: prof.identity.followers,
              engagement: prof.signals.engagementRate,
              branch: branchOf(`${prof.identity.name} ${realHandle} ${prof.identity.bio}`),
              ...(ours ? { verified: ours.verified, signupId: ours.signupId } : {}),
            };
            keepPictures([card]);
            const { rawPicture: _drop, ...clean } = card;
            rows[i] = {
              input,
              kind: want.kind,
              status: "found",
              free,
              card: clean,
              extra: {
                bio: prof.identity.bio.slice(0, 280),
                posts: prof.identity.posts,
                lastPostAt: prof.signals.lastPostAt,
                postsPerWeek: prof.signals.postsPerWeek,
                verifiedAccount: prof.identity.verified,
                category: prof.identity.category,
                country: prof.identity.country,
              },
            };
          } catch (e: any) {
            rows[i] = { input, status: "error", message: e?.message ?? "Couldn't read this one." };
          }
        }),
      );
      return { rows, lookups: unlimited ? null : { used, allowance: perMonth } };
    }),
  );

  // ---- The hero's demo: a trimmed profile for creators we've already paid for ---
  //      Public (the hero plays before anyone signs in), so it only ever reads
  //      the cache — never buys — and carries headline numbers, not the profile.
  //      SHOWCASE adds featured accounts beyond our own lineup, first in line.
  app.get("/api/discover/showcase", (_req, res) =>
    send(res, async () => {
      res.set("Cache-Control", "public, max-age=300, s-maxage=300");
      // Only the featured accounts, in order; our own lineup cards lend them their photo and show.
      const lineup = (await verifiedCreators()).filter((c) => c.platform && c.handle);
      const wanted = SHOWCASE.map((k) => {
        const [platform, handle] = k.split(":");
        return { platform, handle, card: lineup.find((c) => c.platform === platform && c.handle.toLowerCase() === handle.toLowerCase()) ?? null };
      });
      const keys = wanted.flatMap((w) => [`analytics:${w.platform}:${w.handle.toLowerCase()}`, `raw:${w.platform}:${w.handle.toLowerCase()}`]);
      const rows = keys.length ? await db.select().from(discoveryCache).where(inArray(discoveryCache.key, keys)) : [];
      const byKey = new Map(rows.map((r) => [r.key, r.payload]));
      const out = [];
      for (const w of wanted) {
        const a = byKey.get(`analytics:${w.platform}:${w.handle.toLowerCase()}`);
        if (!a) continue;
        const full = JSON.parse(a);
        const acct = byKey.get(`raw:${w.platform}:${w.handle.toLowerCase()}`);
        const p = buildProfile(w.platform, w.handle, full.raw, acct ? JSON.parse(acct) : null, full.fetchedAt);
        const aud = p.audiences.followers ?? p.audiences.likers ?? p.audiences.commenters ?? null;
        if (!aud) continue;
        out.push({
          platform: w.platform,
          handle: w.handle,
          name: w.card?.name ?? p.identity.name,
          picture: w.card?.picture || (acct ? pic(w.platform, w.handle, String(JSON.parse(acct).profile_picture_hd ?? JSON.parse(acct).profile_picture ?? "")) : p.identity.picture),
          show: w.card?.verified?.show ?? "",
          verified: !!w.card,
          branch: w.card?.branch ?? "",
          followers: w.card?.followers ?? p.identity.followers,
          engagement: w.card?.engagement ?? p.signals.engagementRate,
          realReach: p.signals.realReach,
          realPct: p.signals.realPct,
          credibility: aud.credibility,
          credibilityClass: aud.credibilityClass,
          types: aud.types,
          topCountry: p.signals.topCountry,
          femalePct: p.signals.femalePct,
          postsPerWeek: p.signals.postsPerWeek,
          interests: aud.interests.slice(0, 3).map((i) => ({ name: i.name, pct: i.pct })),
          // The whole profile, for the demo panel to render as the real thing.
          profile: p,
        });
        if (out.length >= 14) break;
      }
      // Featured first, then the ones with a full audience reading, so the demo has something to show.
      return out
        .map((x, k) => ({ x, k, rank: SHOWCASE.includes(`${x.platform}:${x.handle}`) ? 0 : x.credibility != null ? 1 : 2 }))
        .sort((a, b) => a.rank - b.rank || a.k - b.k)
        .slice(0, 10)
        .map(({ x }) => x);
    }),
  );

  app.get("/api/discover/sample", (_req, res) =>
    send(res, async () => {
      res.set("Cache-Control", "public, max-age=300, s-maxage=300");
      const s = await readSample();
      return s ?? { none: true };
    }),
  );

  app.post("/api/admin/discover/sample", (req, res) =>
    send(res, async () => {
      if (!getAdminEmail(req) && !(await adminKeyOk(req))) throw new HttpError(403, "Only an admin can spend credits on this.");
      // The same request the search sends for this question with no filters,
      // so it shares that search's cache.
      const body = { platform: SAMPLE_PLATFORM, nlp_search: SAMPLE_QUERY, paging: { limit: PAGE_SIZE, page: 0 }, sort: { sort_by: "relevancy", sort_order: "desc" }, filters: {} };
      const found = await cached(`search:${hash(body)}`, 7 * DAY, async () => {
        const r = await ic("/discovery/", body);
        const accounts = (r?.accounts ?? []).map((a: any) => toCard(SAMPLE_PLATFORM, a));
        keepPictures(accounts);
        return { total: num(r?.total) ?? 0, accounts, understood: r?.nlp_search ?? null, applied: r?.applied_filters ?? null };
      });
      const plain = (found.accounts as CreatorCard[]).map(({ rawPicture: _r, ...c }) => c).filter((c) => c.handle);
      // Every row's full read, kept for good.
      let bought = 0;
      await Promise.all(plain.map(async (c) => {
        const k = `analytics:${c.platform}:${c.handle.toLowerCase()}`;
        if (await isFresh(k, 3650 * DAY)) return;
        await cached(k, 3650 * DAY, async () => normalizeAnalytics(c.platform, c.handle, await ic("/creators/enrich/handle/analytics/", { handle: c.handle, platform: c.platform, include_lookalikes: false }))).then(() => { bought++; }).catch(() => null);
      }));
      const results = await withExtras(await withBasics(plain));
      const payload: SamplePayload = { q: SAMPLE_QUERY, platform: SAMPLE_PLATFORM, total: found.total, understood: found.understood, results, builtAt: new Date().toISOString() };
      await db.insert(discoveryCache).values({ key: SAMPLE_KEY, payload: JSON.stringify(payload), createdAt: payload.builtAt })
        .onConflictDoUpdate({ target: discoveryCache.key, set: { payload: JSON.stringify(payload), createdAt: payload.builtAt } });
      sampleMemo = null;
      return { rows: results.length, filled: results.filter((r) => r.extra).length, bought, credits: Math.round((bought * 0.8 + plain.length * 0.03) * 100) / 100 };
    }),
  );

  // ---- Admin: buy the analytics for a page of results, to fill the list columns ----
  //      0.8 credits a creator the first time, nothing after. Admin only: it spends.
  app.post("/api/admin/discover/fill", (req, res) =>
    send(res, async () => {
      if (!getAdminEmail(req) && !(await adminKeyOk(req))) throw new HttpError(403, "Only an admin can spend credits on this.");
      const rows = (Array.isArray(req.body?.rows) ? req.body.rows : []).slice(0, 12)
        .map((r: any) => ({ platform: asPlatform(r?.platform), handle: String(r?.handle ?? "").replace(/^@/, "").trim().slice(0, 100) }))
        .filter((r: { handle: string }) => r.handle);
      let bought = 0;
      await Promise.all(rows.map(async (r: { platform: string; handle: string }) => {
        const k = `analytics:${r.platform}:${r.handle.toLowerCase()}`;
        if (await isFresh(k, 30 * DAY)) return;
        await cached(k, 30 * DAY, async () => normalizeAnalytics(r.platform, r.handle, await ic("/creators/enrich/handle/analytics/", { handle: r.handle, platform: r.platform, include_lookalikes: false }))).then(() => { bought++; }).catch(() => null);
      }));
      return { rows: await withExtras(rows), bought, credits: Math.round(bought * 0.8 * 100) / 100 };
    }),
  );

  app.get("/api/discover/pic/:platform/:handle", async (req, res) => {
    const platform = asPlatform(req.params.platform);
    const handle = String(req.params.handle ?? "").toLowerCase().slice(0, 100);
    const saved = await savePicture(platform, handle, String(req.query.u ?? "")).catch(() => null);
    if (!saved) return res.status(404).end();
    res.set("Cache-Control", "public, max-age=86400, s-maxage=2592000");
    res.redirect(302, saved);
  });

  /**
   * Creator pictures, through us: their links expire in a day and some CDNs
   * refuse to be shown on another site. Only image hosts we expect.
   */
  app.get("/api/discover/img", async (req, res) => {
    const u = String(req.query.u ?? "");
    let url: URL;
    try {
      url = new URL(u);
    } catch {
      return res.status(400).end();
    }
    const okHost = /(^|\.)(cdninstagram\.com|fbcdn\.net|ytimg\.com|ggpht\.com|googleusercontent\.com|tiktokcdn(-us)?\.com|tiktokcdn\.com|ibyteimg\.com|twimg\.com|jtvnw\.net|influencers\.club|amazonaws\.com|cloudfront\.net|imgix\.net|influencersclub\.workers\.dev|onsocial\.ai)$/i.test(url.hostname);
    if (url.protocol !== "https:" || !okHost) return res.status(404).end();
    try {
      const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } });
      const type = r.headers.get("content-type") ?? "";
      if (!r.ok || !type.startsWith("image/")) return res.status(404).end();
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 3_000_000) return res.status(413).end();
      res.set("Content-Type", type);
      res.set("Cache-Control", "public, max-age=86400, s-maxage=604800");
      res.send(buf);
    } catch {
      res.status(404).end();
    }
  });
}

// ---------------------------------------------------------------------------
// Analytics, read defensively: the per-platform shapes are only partly
// documented, so each figure is read from its likely keys and the raw
// answer is kept in the cache for correcting the readers later.
// ---------------------------------------------------------------------------

function normalizeAnalytics(platform: string, handle: string, r: any) {
  const res0 = r?.result ?? r ?? {};
  const p = res0[platform] ?? res0;
  const weighted = (arr: any, n: number, nameKey = "name") =>
    (Array.isArray(arr) ? arr : [])
      .map((x: any) => ({ name: String(x?.[nameKey] ?? x?.code ?? ""), pct: Math.round((num(x?.weight) ?? 0) * 1000) / 10 }))
      .filter((x: { name: string; pct: number }) => x.name && x.pct > 0)
      .slice(0, n);
  // Follower growth: "12_months_ago: -3.4" and so on, oldest first.
  const g = pick(p, "creator_follower_growth") ?? {};
  const growth = Object.entries(g)
    .map(([k, v]) => ({ monthsAgo: Number(String(k).match(/\d+/)?.[0] ?? 0), pct: num(v) }))
    .filter((x) => x.monthsAgo && x.pct != null)
    .sort((a, b) => b.monthsAgo - a.monthsAgo) as { monthsAgo: number; pct: number }[];
  const aud = pick(p, "audience.audience_followers.data") ?? {};
  const types = Object.fromEntries((Array.isArray(aud.audience_types) ? aud.audience_types : []).map((t: any) => [String(t?.code), Math.round((num(t?.weight) ?? 0) * 1000) / 10]));
  const genders = Object.fromEntries((Array.isArray(aud.audience_genders) ? aud.audience_genders : []).map((t: any) => [String(t?.code).toLowerCase(), Math.round((num(t?.weight) ?? 0) * 1000) / 10]));
  const hashtags = (Array.isArray(p.hashtags_count) ? p.hashtags_count.map((h: any) => String(h?.name ?? "")) : Array.isArray(p.hashtags) ? p.hashtags.map(String) : [])
    .filter((h: string) => h && h.length > 1)
    .slice(0, 16);
  const unique = (xs: any[]) => Array.from(new Set(xs.map((x) => String(x)).filter(Boolean)));
  return {
    platform,
    handle,
    incomeMin: num(pick(p, "income.min")),
    incomeMax: num(pick(p, "income.max")),
    likesMedian: num(pick(p, "likes_median")),
    commentsMedian: num(pick(p, "comments_median")),
    reelsPercent: num(pick(p, "reels_percentage_last_12_posts")),
    reelsMedianViews: num(pick(p, "reels.median_view_count", "reels.avg_view_count")),
    growth,
    hashtags,
    brandsMentioned: unique(Array.isArray(p.brands_found) ? p.brands_found : []).slice(0, 12),
    collaborators: unique((Array.isArray(p.tagged) ? p.tagged : []).map((t: any) => t?.username).filter((u: string) => u && u.toLowerCase() !== handle.toLowerCase())).slice(0, 10),
    pastSponsors: (Array.isArray(p.past_sponsors) ? p.past_sponsors : []).map((s: any) => ({ brand: String(s?.brand_handle ?? s?.brand ?? s?.username ?? ""), posts: num(s?.post_count ?? s?.posts), lastSeen: String(s?.last_seen ?? "") })).filter((s: any) => s.brand).slice(0, 12),
    promotesAffiliates: pick(p, "promotes_affiliate_links") ?? null,
    hasMerch: pick(p, "has_merch") ?? null,
    audience: {
      credibility: num(aud.audience_credibility) != null ? Math.round((num(aud.audience_credibility) as number) * 100) : null,
      credibilityClass: String(aud.credibility_class ?? ""),
      realPct: types.real ?? null,
      suspiciousPct: types.suspicious ?? null,
      massFollowersPct: types.mass_followers ?? null,
      influencersPct: types.influencers ?? null,
      femalePct: genders.female ?? null,
      malePct: genders.male ?? null,
      ages: weighted(aud.audience_ages, 6, "code"),
      countries: weighted(aud.audience_geo?.countries, 5),
      states: weighted(aud.audience_geo?.states, 5),
      cities: weighted(aud.audience_geo?.cities, 5),
      languages: weighted(aud.audience_languages, 3),
      interests: weighted(aud.audience_interests, 8),
      brandAffinity: weighted(aud.audience_brand_affinity, 10),
    },
    fetchedAt: new Date().toISOString(),
    raw: res0,
  };
}
