// Admin → Discovery count (22 Dec 2026, PM for Andrew's year-end infographic; Andrew said yes to up to 3 Influencers Club credits):
// how many creators on a platform match some words, as ONE number. A count asks the index for a single result and keeps only the
// total, so no name, handle or picture is ever read into the answer. Cached 7 days per request (a repeat is free), and a hard
// lifetime cap on what this route may spend. The logic is here, with its dependencies handed in, so the tests can run it with
// fakes and spend nothing; server/discovery.ts wires in the real index, cache and settings.
import crypto from "node:crypto";

/** The most this route may spend, in Influencers Club credits, ever. Not a setting: raising it is a code change. */
export const COUNT_CAP = 3;
export const COUNT_SPENT_KEY = "ic_count_spent";
export const COUNT_CACHE_MS = 7 * 86_400_000;

export class CountError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export type CountMode = "keywords" | "ai";
export interface CountReq { platform: string; words: string[]; mode: CountMode }
export interface CountAnswer { platform: string; words: string[]; mode: CountMode; total: number; creditsLeft?: number; cached: boolean }

/** What a user types for a platform, and what the index calls it. */
const PLATFORM_NAMES: Record<string, string> = { instagram: "instagram", tiktok: "tiktok", youtube: "youtube", twitch: "twitch", x: "twitter", twitter: "twitter" };

export function parseCountReq(q: Record<string, unknown>): CountReq {
  const platform = PLATFORM_NAMES[String(q.platform ?? "").trim().toLowerCase()];
  if (!platform) throw new CountError(400, "platform must be instagram, tiktok, youtube, x or twitch.");
  const mode: CountMode = q.mode === "ai" ? "ai" : q.mode === "keywords" ? "keywords" : (() => { throw new CountError(400, "mode must be keywords or ai."); })();
  const words = Array.from(new Set(String(q.words ?? "").split(",").map((w) => w.trim().toLowerCase().replace(/\s+/g, " ")).filter((w) => w.length > 1 && w.length <= 60))).slice(0, 10);
  if (!words.length) throw new CountError(400, "words is a comma-separated list, like words=veteran,military spouse.");
  return { platform, words, mode };
}

/** The one request the index is asked: a single result of the first page, so the cost is the smallest it allows. */
export function bodyFor(r: CountReq) {
  return {
    platform: r.platform,
    ...(r.mode === "ai" ? { nlp_search: r.words.join(" or ") } : {}),
    paging: { limit: 1, page: 0 },
    sort: { sort_by: "relevancy", sort_order: "desc" },
    filters: r.mode === "keywords" ? { keywords_in_bio: r.words } : {},
  };
}
/** The cache key: the same platform, words (in any order) and mode is the same question. */
export const countKey = (r: CountReq) => `count:${crypto.createHash("sha1").update(JSON.stringify({ p: r.platform, w: [...r.words].sort(), m: r.mode })).digest("hex").slice(0, 20)}`;

/** Only a number leaves: whatever else the index sent (accounts, handles, pictures) is dropped here. */
export function totalOf(raw: unknown): number {
  const t = Number((raw as { total?: unknown } | null)?.total);
  return Number.isFinite(t) && t >= 0 ? Math.round(t) : 0;
}
/** A credits balance from the index's free balance call, whatever shape it has; undefined if it isn't a number. */
export function creditsOf(raw: unknown): number | undefined {
  const o = raw as Record<string, unknown> | null;
  for (const k of ["credits_left", "credits", "balance", "remaining"]) { const n = Number(o?.[k]); if (o && o[k] != null && Number.isFinite(n)) return n; }
  return undefined;
}

export interface CountDeps {
  /** Credits this route has spent so far, ever. */
  spent: () => Promise<number>;
  addSpent: (credits: number) => Promise<void>;
  /** A saved answer younger than COUNT_CACHE_MS, or null. */
  cachedAnswer: (key: string) => Promise<{ total: number; creditsLeft?: number } | null>;
  saveAnswer: (key: string, a: { total: number; creditsLeft?: number }) => Promise<void>;
  /** The search call, and what it is priced at (an estimate before it, in credits). */
  search: (body: ReturnType<typeof bodyFor>) => Promise<unknown>;
  estimate: number;
  /** The index's free balance call, read before and after to measure what was really spent. */
  balance: () => Promise<number | undefined>;
}

let running = false;
export async function runCount(r: CountReq, d: CountDeps): Promise<CountAnswer> {
  const key = countKey(r);
  const hit = await d.cachedAnswer(key);
  if (hit) return { ...r, total: hit.total, ...(hit.creditsLeft !== undefined ? { creditsLeft: hit.creditsLeft } : {}), cached: true };
  // The guard: nothing is asked of the index once this route has used its credits, or if this ask could pass them.
  const spent = await d.spent();
  if (spent + d.estimate > COUNT_CAP + 1e-9) throw new CountError(429, `This route has used its ${COUNT_CAP}-credit limit (${spent.toFixed(2)} spent). It will not ask the index again.`);
  if (running) throw new CountError(429, "A count is already running. Try again in a moment.");
  running = true;
  try {
    const before = await d.balance().catch(() => undefined);
    const raw = await d.search(bodyFor(r));
    const after = await d.balance().catch(() => undefined);
    // What it really cost: the drop in the balance when both reads are numbers, never less than the estimate.
    const measured = before !== undefined && after !== undefined && before >= after ? before - after : 0;
    await d.addSpent(Math.max(d.estimate, Math.round(measured * 1000) / 1000));
    const out = { total: totalOf(raw), ...(after !== undefined ? { creditsLeft: after } : {}) };
    await d.saveAnswer(key, out);
    return { ...r, ...out, cached: false };
  } finally { running = false; }
}

/** The index's niche list as plain labels, whatever wrapper it comes in, and the ones that sound military. Labels only. */
export function nichesOf(json: unknown): { items: string[]; militaryMatches: string[] } {
  const o = json as Record<string, unknown> | unknown[] | null;
  const list: unknown[] = Array.isArray(o) ? o : Array.isArray((o as any)?.results) ? (o as any).results : Array.isArray((o as any)?.data) ? (o as any).data : Array.isArray((o as any)?.niches) ? (o as any).niches : Array.isArray((o as any)?.items) ? (o as any).items : [];
  const items = list.map((x) => (typeof x === "string" ? x : String((x as any)?.name ?? (x as any)?.label ?? (x as any)?.niche ?? (x as any)?.value ?? ""))).map((x) => x.trim()).filter(Boolean);
  return { items, militaryMatches: items.filter((x) => /\b(military|veteran|vet|armed forces|army|navy|marine|air force|coast guard|service ?member|spouse|defense|patriot)/i.test(x)) };
}
