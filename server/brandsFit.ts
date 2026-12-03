// Brands that fit your show (Andrew, 3 Dec 2026: "Yes, build it").
//
// 1. Topics: Claude reads the account's latest transcribed episodes (Ask my show's show_transcripts, read only)
//    once per new transcript, and gives topics (with the episodes that cover them), the audience, and short
//    quotes. A quote is kept only if its words are really in that episode's transcript.
// 2. Searches: every topic carries a short ad-library phrase. Phrases are shared by every show, and one phrase
//    is searched once for all of them (SerpApi meta_ad_library, the same as Prospects), kept 7 days.
//    Budget: a weekly cap (40 to start), and no search at all once the account has 150 or fewer left
//    (account.json is free and read before every search). Never a retry, never a loop.
// 3. Match: each advertiser is scored against the show's topics, and the top 10 carry a plain fit reason.
// 4. A pitch the podcaster sends from their own email, built only from the show's real numbers.
//
// Behind a launch switch (brandfit:settings, off). Nothing here ever sends anything.
import type { Express, RequestHandler } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { waitUntil } from "@vercel/functions";
import { db, storage, schemaIsReady } from "./storage.js";
import { requireHostSession, getSessionEmail } from "./session.js";
import { serpApiKey } from "./prospects.js";
import { hostedAsStats, forwardedSources, readFeed } from "./hosting.js";
import { discoveryCache, hostedEpisodes, hostedShows, showTranscripts } from "../shared/schema.js";

const now = () => new Date().toISOString();
const DAY = 24 * 3600_000;
export const NEEDED = 3;
const MAX_EPISODES = 8;
const MAX_TERMS_PER_SHOW = 6;
export const FLOOR = 150;
const SETTINGS = "brandfit:settings";
const LAST_RUN = "brandfit:last-run";
const topicsKey = (email: string) => `brandfit:topics:${email}`;
const pitchedKey = (email: string) => `brandfit:pitched:${email}`;
const buildingKey = (email: string) => `brandfit:building:${email}`;
const feedKey = (email: string) => `brandfit:feed:${email}`;
const termKey = (term: string) => `brandfit:meta:US:${term}`;
/** The week's search count, keyed by its Monday (UTC). */
export function weekKey(d = new Date()): string {
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  m.setUTCDate(m.getUTCDate() - ((m.getUTCDay() + 6) % 7));
  return `brandfit:week:${m.toISOString().slice(0, 10)}`;
}
export const normTerm = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
const normWords = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[^a-z0-9']+/g, " ").replace(/\s+/g, " ").trim();

async function getJson<T>(key: string, blank: T): Promise<T> {
  try { const v = await storage.getSetting(key); return v ? (JSON.parse(v) as T) : blank; } catch { return blank; }
}
const setJson = (key: string, v: unknown) => storage.setSetting(key, JSON.stringify(v));

// ---- Settings and the launch switch --------------------------------------------------------------

export type Settings = { launch: "off" | "list" | "all"; emails: string[]; weeklyCap: number; auto: boolean };
const DEFAULTS: Settings = { launch: "off", emails: [], weeklyCap: 40, auto: false };
export async function settings(): Promise<Settings> {
  const s = await getJson<Partial<Settings>>(SETTINGS, {});
  return {
    launch: s.launch === "list" || s.launch === "all" ? s.launch : "off",
    emails: Array.isArray(s.emails) ? s.emails.map((e) => String(e).trim().toLowerCase()).filter(Boolean) : [],
    weeklyCap: Number.isFinite(Number(s.weeklyCap)) ? Math.max(0, Math.min(200, Math.round(Number(s.weeklyCap)))) : DEFAULTS.weeklyCap,
    auto: s.auto === true,
  };
}
const isOn = (s: Settings, email: string) => s.launch === "all" || (s.launch === "list" && s.emails.includes(email));

// ---- Topics ---------------------------------------------------------------------------------------

type Line = [number, number, string, string];
/** keywords: words an ad about this topic would use; the ad's own words are matched against them (not the search phrase). */
export type Topic = { name: string; search: string; keywords?: string[]; episodes: string[]; quotes: { key: string; text: string }[] };
export type Topics = { sig: string; at: string; audience: string; topics: Topic[]; episodes: Record<string, { number: number | null; title: string }> };

/** The account's done transcripts, newest first (ids and titles only). */
async function doneTranscripts(email: string) {
  return db.select({ id: showTranscripts.id, key: showTranscripts.episodeKey, title: showTranscripts.title, publishedAt: showTranscripts.publishedAt })
    .from(showTranscripts)
    .where(and(sql`lower(${showTranscripts.email}) = ${email}`, eq(showTranscripts.status, "done")))
    .orderBy(desc(showTranscripts.publishedAt), desc(showTranscripts.id));
}
const sigOf = (rows: { id: number }[]) => rows.slice(0, MAX_EPISODES).map((r) => r.id).sort((a, b) => a - b).join(",");

const textOf = (linesJson: string) => {
  try { return (JSON.parse(linesJson || "[]") as Line[]).map((l) => String(l?.[3] ?? "").trim()).filter(Boolean).join(" "); } catch { return ""; }
};
/** A long episode is read at its start, middle and end, about 24,000 characters in all. */
const sampleOf = (t: string) => (t.length <= 24_000 ? t : [t.slice(0, 8000), t.slice(Math.floor(t.length / 2) - 4000, Math.floor(t.length / 2) + 4000), t.slice(-8000)].join("\n[…]\n"));

/** Claude reads the episodes once. Quotes not found word for word in their episode are dropped. */
export async function buildTopics(email: string): Promise<Topics | null> {
  await schemaIsReady();
  const done = await doneTranscripts(email);
  if (done.length < NEEDED) return null;
  const use = done.slice(0, MAX_EPISODES);
  const full = await db.select({ id: showTranscripts.id, lines: showTranscripts.lines }).from(showTranscripts).where(inArray(showTranscripts.id, use.map((r) => r.id)));
  const text = new Map(full.map((r) => [r.id, textOf(r.lines)]));
  const hostedIds = use.map((r) => (/^hosted:(\d+)$/.exec(r.key) ?? [])[1]).filter(Boolean).map(Number);
  const nums = new Map<number, number | null>();
  if (hostedIds.length) for (const e of await db.select({ id: hostedEpisodes.id, n: hostedEpisodes.episodeNumber }).from(hostedEpisodes).where(inArray(hostedEpisodes.id, hostedIds))) nums.set(e.id, e.n ?? null);
  const episodes: Topics["episodes"] = {};
  const label = new Map<string, string>();
  use.forEach((r, i) => {
    const hid = Number((/^hosted:(\d+)$/.exec(r.key) ?? [])[1] || 0);
    episodes[r.key] = { number: hid ? nums.get(hid) ?? null : null, title: r.title.trim() };
    label.set(`E${i + 1}`, r.key);
  });
  const doc = use.map((r, i) => `<episode id="E${i + 1}" title="${r.title.replace(/"/g, "'")}">\n${sampleOf(text.get(r.id) ?? "")}\n</episode>`).join("\n\n");
  const out = await new Anthropic().messages.create({
    model: "claude-sonnet-5",
    max_tokens: 3000,
    system: `You read a podcast's episode transcripts so we can find sponsors that fit the show. Return JSON only:
{"audience":"…","topics":[{"name":"…","search":"…","keywords":["…"],"episodes":["E1"],"quotes":[{"ep":"E1","text":"…"}]}]}
- audience: who listens, as a short noun phrase with no period, under 15 words (e.g. "veterans and military families starting a business").
- topics: 4 to 8 subjects the show really talks about, the most covered first. name: 1 to 4 plain words. episodes: every episode id that talks about it.
- search: 1 to 3 words a company would put in an ad to these listeners about this topic (a need or a product, like "sleep apnea" or "VA home loan"). Never a person's name or the show's name.
- keywords: 4 to 10 single words a company's ad would use if its product really fits this topic (for sleep: "sleep", "insomnia", "mattress", "cpap", "nightmares"). Specific words only: never "veteran", "military", "discount", "service" or "family".
- quotes: 0 to 2 per topic, copied word for word from the transcript of that episode, 8 to 30 words, something a sponsor would like to hear. No changes, no "…".`,
    messages: [{ role: "user", content: doc }],
  });
  const raw = out.content.filter((c) => c.type === "text").map((c) => (c as { text: string }).text).join("");
  const m = raw.match(/\{[\s\S]*\}/);
  let j: { audience?: unknown; topics?: unknown[] } = {};
  try { j = m ? JSON.parse(m[0]) : {}; } catch { j = {}; }
  const topics: Topic[] = [];
  const seen = new Set<string>();
  for (const t of (Array.isArray(j.topics) ? j.topics : []) as Record<string, unknown>[]) {
    const name = String(t?.name ?? "").trim().slice(0, 60);
    const search = normTerm(String(t?.search ?? ""));
    const eps = Array.from(new Set((Array.isArray(t?.episodes) ? t.episodes : []).map((e) => label.get(String(e))).filter((k): k is string => !!k)));
    if (!name || !search || !eps.length || seen.has(search)) continue;
    seen.add(search);
    const quotes: Topic["quotes"] = [];
    for (const q of (Array.isArray(t?.quotes) ? t.quotes : []) as Record<string, unknown>[]) {
      const key = label.get(String(q?.ep ?? ""));
      const qt = String(q?.text ?? "").trim().replace(/^["“]|["”]$/g, "");
      const words = normWords(qt).split(" ").length;
      if (!key || words < 6 || words > 40) continue;
      const id = use.find((r) => r.key === key)?.id;
      if (!id || !normWords(text.get(id) ?? "").includes(normWords(qt))) continue; // not their words: dropped
      quotes.push({ key, text: qt.slice(0, 300) });
      if (quotes.length >= 2) break;
    }
    const keywords = Array.from(new Set((Array.isArray(t?.keywords) ? t.keywords : []).map((k) => normWords(String(k))).filter((k) => k.length > 2 && !k.includes(" ") && !GENERIC.has(stem(k))))).slice(0, 12);
    topics.push({ name, search, keywords, episodes: eps, quotes });
  }
  const result: Topics = { sig: sigOf(done), at: now(), audience: String(j.audience ?? "").trim().replace(/\.$/, "").slice(0, 140), topics: topics.slice(0, 8), episodes };
  await setJson(topicsKey(email), result);
  return result;
}

/** Topics as stored, and whether a new transcript has landed since. */
async function topicsState(email: string) {
  const done = await doneTranscripts(email);
  const t = await getJson<Topics | null>(topicsKey(email), null);
  return { done, topics: t, stale: done.length >= NEEDED && (!t || t.sig !== sigOf(done)) };
}

/** Start reading topics in the background, once (a claim keeps two visits from both paying for it). */
async function startBuild(email: string): Promise<boolean> {
  const at = Date.parse((await storage.getSetting(buildingKey(email))) || "") || 0;
  if (Date.now() - at < 5 * 60_000) return false;
  await storage.setSetting(buildingKey(email), now());
  const work = buildTopics(email).catch((e) => console.warn("Brands fit topics failed:", email, (e as Error).message)).finally(() => storage.setSetting(buildingKey(email), "").catch(() => undefined));
  try { waitUntil(work); } catch { /* not on Vercel: it runs on */ }
  return true;
}

// ---- Searches -------------------------------------------------------------------------------------

export type BrandAd = {
  id: string; name: string; adsRunning: number; active: boolean; text: string; imageUrl: string | null; adLibraryUrl: string;
  pageUrl: string; facebookUrl: string; logoUrl: string | null; website: string; blob: string;
};
type TermCache = { term: string; at: string; brands: BrandAd[] };

const domainOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const NOT_SITES = /(^|\.)(facebook|fb|instagram|messenger|whatsapp|linktr|bit|tinyurl|google|youtube|amazon|shopify|myshopify|wixsite|squarespace|lnk|l\.facebook)\./;
/** The link's domain, if it's the advertiser's own (its name and the domain agree); else "". */
export function brandSite(name: string, domain: string): string {
  if (!domain || NOT_SITES.test(`.${domain}.`)) return "";
  const labels = domain.split(".");
  const base = (labels.length >= 3 && /^(co|com|org|net)$/.test(labels[labels.length - 2]) ? labels[labels.length - 3] : labels[labels.length - 2] ?? "").replace(/[^a-z0-9]/g, "");
  const compact = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const bare = compact.replace(/(inc|llc|co|company|corp|official|us|usa)$/, "");
  if (base.length < 3 || compact.length < 3) return "";
  if (compact.includes(base) || (bare.length >= 4 && base.includes(bare))) return domain;
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !["inc", "llc", "company", "official", "the"].includes(w));
  return words.length && words.every((w) => base.includes(w)) ? domain : "";
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const httpsOr = (u: unknown): string | null => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);

/** SerpApi's ads for a phrase, grouped by advertiser. */
export function groupAds(ads: Record<string, any>[]): BrandAd[] {
  const by = new Map<string, BrandAd>();
  for (const ad of ads) {
    const name = String(ad?.page_name ?? "").trim();
    if (!name) continue;
    const id = ad.page_id ? `fb:${String(ad.page_id).replace(/\D/g, "")}` : `name:${slug(name)}`;
    const body = String(ad.body || ad.cards?.[0]?.body || ad.title || "").trim();
    const image = httpsOr(ad.images?.[0]?.resized_image) ?? httpsOr(ad.images?.[0]?.original_image) ?? httpsOr(ad.cards?.[0]?.resized_image) ?? httpsOr(ad.cards?.[0]?.original_image)
      ?? httpsOr(ad.videos?.[0]?.video_preview_image) ?? httpsOr(ad.cards?.[0]?.video_preview_image) ?? httpsOr(ad.extra_images?.[0]?.resized_image);
    const adLib = httpsOr(ad.details_link) ?? (ad.ad_archive_id ? `https://www.facebook.com/ads/library/?id=${encodeURIComponent(String(ad.ad_archive_id))}` : "");
    const b = by.get(id) ?? {
      id, name, adsRunning: 0, active: false, text: "", imageUrl: null, adLibraryUrl: "",
      pageUrl: ad.page_id ? `https://www.facebook.com/ads/library/?view_all_page_id=${encodeURIComponent(String(ad.page_id))}` : "",
      facebookUrl: httpsOr(ad.page_profile_link) ?? (ad.page_id ? `https://www.facebook.com/${encodeURIComponent(String(ad.page_id))}` : ""),
      logoUrl: httpsOr(ad.page_profile_picture), website: "", blob: "",
    };
    b.adsRunning++;
    b.active = b.active || ad.is_active !== false;
    // The first ad with words is the sample; its picture and Ad Library link go with it.
    if (!b.text && body) { b.text = body.slice(0, 500); b.imageUrl = image; b.adLibraryUrl = adLib || b.adLibraryUrl; }
    if (!b.adLibraryUrl && adLib) b.adLibraryUrl = adLib;
    if (!b.imageUrl && image && !b.text) b.imageUrl = image;
    if (!b.logoUrl) b.logoUrl = httpsOr(ad.page_profile_picture);
    // An ad can send people to someone else's shop (GOVX → hostagetape.com): the link is the brand's site only when its name says so.
    if (!b.website) b.website = brandSite(name, domainOf(String(ad.link || ad.cards?.[0]?.link || "")));
    if (b.blob.length < 1500) b.blob = `${b.blob} ${name} ${body} ${String(ad.title ?? "")} ${String(ad.link_description ?? "")}`.slice(0, 1500);
    by.set(id, b);
  }
  return Array.from(by.values());
}

/** Searches left on the SerpApi account (free call). null: couldn't tell, so nothing is searched. */
export async function accountLeft(): Promise<number | null> {
  const k = serpApiKey();
  if (!k) return null;
  try {
    const r = await fetch(`https://serpapi.com/account.json?api_key=${encodeURIComponent(k)}`, { signal: AbortSignal.timeout(8000) });
    const j = (await r.json().catch(() => ({}))) as { total_searches_left?: number; error?: string };
    const n = Number(j.total_searches_left);
    return r.ok && !j.error && Number.isFinite(n) ? n : null;
  } catch { return null; }
}

/** One search, one page (up to 30 ads). Throws on anything but results or "no results". */
async function searchTerm(term: string): Promise<BrandAd[]> {
  const params = new URLSearchParams({ engine: "meta_ad_library", q: term, country: "US", active_status: "active", ad_type: "all", sort_by: "impressions_high_to_low", api_key: serpApiKey() });
  const res = await fetch(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(45_000) });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.ok && typeof body.error === "string" && /hasn't returned any results|no results/i.test(body.error)) return [];
  if (!res.ok || typeof body.error === "string") throw Object.assign(new Error(String(body.error ?? `SerpApi said ${res.status}`).slice(0, 200)), { status: res.status });
  return groupAds((body.ads as Record<string, any>[] | undefined) ?? []);
}

async function cachedTerms(terms: string[]): Promise<Map<string, TermCache>> {
  if (!terms.length) return new Map();
  const rows = await db.select().from(discoveryCache).where(inArray(discoveryCache.key, terms.map(termKey)));
  const out = new Map<string, TermCache>();
  for (const r of rows) { try { const c = JSON.parse(r.payload) as TermCache; out.set(c.term, c); } catch { /* skip */ } }
  return out;
}

/** The accounts the run covers: the switch's list (or, switched on for all, every account with enough transcripts). */
async function runAccounts(s: Settings, only?: string): Promise<string[]> {
  if (only) return [only.trim().toLowerCase()];
  if (s.launch === "list") return s.emails;
  if (s.launch !== "all") return [];
  const rows = await db.execute(sql`SELECT lower(email) AS email FROM show_transcripts WHERE status = 'done' GROUP BY lower(email) HAVING count(*) >= ${NEEDED}`);
  return ((rows as { rows?: { email: string }[] }).rows ?? (rows as unknown as { email: string }[])).map((r) => r.email);
}

export type Plan = { accounts: number; terms: number; fresh: number; toSearch: number; weeklyCap: number; usedThisWeek: number; accountLeft: number | null; floor: number; wouldSearch: number; list: string[] };

/** Which phrases need a search: new ones, then the oldest past 7 days. Phrases more shows share go first. */
async function planFor(emails: string[], s: Settings) {
  const use = new Map<string, { shows: number; weight: number }>();
  for (const e of emails) {
    const t = await getJson<Topics | null>(topicsKey(e), null);
    for (const tp of (t?.topics ?? []).slice(0, MAX_TERMS_PER_SHOW)) {
      const u = use.get(tp.search) ?? { shows: 0, weight: 0 };
      u.shows++; u.weight = Math.max(u.weight, tp.episodes.length);
      use.set(tp.search, u);
    }
  }
  const cache = await cachedTerms(Array.from(use.keys()));
  const due = Array.from(use.entries())
    .filter(([term]) => { const c = cache.get(term); return !c || Date.now() - Date.parse(c.at) >= 7 * DAY; })
    .sort((a, b) => Number(!!cache.get(a[0])) - Number(!!cache.get(b[0])) || b[1].shows - a[1].shows || b[1].weight - a[1].weight)
    .map(([term]) => term);
  const usedThisWeek = Number((await storage.getSetting(weekKey())) || 0) || 0;
  return { terms: use.size, fresh: use.size - due.length, due, usedThisWeek, room: Math.max(0, s.weeklyCap - usedThisWeek) };
}

export async function plan(only?: string): Promise<Plan> {
  const s = await settings();
  const emails = await runAccounts(s, only);
  const p = await planFor(emails, s);
  const left = await accountLeft();
  const byFloor = left == null ? 0 : Math.max(0, left - FLOOR);
  return { accounts: emails.length, terms: p.terms, fresh: p.fresh, toSearch: p.due.length, weeklyCap: s.weeklyCap, usedThisWeek: p.usedThisWeek, accountLeft: left, floor: FLOOR, wouldSearch: Math.min(p.due.length, p.room, byFloor), list: p.due };
}

export type RunResult = { at: string; accounts: number; topicsRead: number; searched: number; failed: number; fresh: number; skipped: number; capHit: boolean; stopped: string; left: number | null };

/** Read topics where a transcript is new, then search what's due, inside the cap. Each phrase is tried once. */
export async function run(opts: { only?: string; search: boolean; maxTopics?: number }): Promise<RunResult> {
  await schemaIsReady();
  const s = await settings();
  const emails = await runAccounts(s, opts.only);
  let topicsRead = 0;
  for (const e of emails) {
    if (topicsRead >= (opts.maxTopics ?? 4)) break;
    const st = await topicsState(e);
    if (!st.stale) continue;
    try { if (await buildTopics(e)) topicsRead++; } catch (err) { console.warn("Brands fit topics failed:", e, (err as Error).message); }
  }
  const p = await planFor(emails, s);
  const out: RunResult = { at: now(), accounts: emails.length, topicsRead, searched: 0, failed: 0, fresh: p.fresh, skipped: 0, capHit: false, stopped: "", left: null };
  if (!opts.search) { out.skipped = p.due.length; out.stopped = p.due.length ? "searching is off" : ""; }
  else {
    let used = p.usedThisWeek;
    for (let i = 0; i < p.due.length; i++) {
      const term = p.due[i];
      if (used >= s.weeklyCap) { out.capHit = true; out.skipped = p.due.length - i; out.stopped = `weekly cap (${s.weeklyCap})`; break; }
      const left = await accountLeft();
      out.left = left;
      if (left == null) { out.skipped = p.due.length - i; out.stopped = "couldn't read searches left"; break; }
      if (left <= FLOOR) { out.skipped = p.due.length - i; out.stopped = `${left} searches left (stop at ${FLOOR})`; break; }
      used++;
      await storage.setSetting(weekKey(), String(used));
      try {
        const brands = await searchTerm(term);
        const payload = JSON.stringify({ term, at: now(), brands } satisfies TermCache);
        await db.insert(discoveryCache).values({ key: termKey(term), payload, createdAt: now() })
          .onConflictDoUpdate({ target: discoveryCache.key, set: { payload, createdAt: now() } });
        out.searched++;
      } catch (err) {
        out.failed++;
        console.warn("Brands fit search failed:", term, (err as Error).message);
        const status = (err as { status?: number }).status ?? 0;
        if (status === 401 || status === 429) { out.skipped = p.due.length - i - 1; out.stopped = `SerpApi said ${status}`; break; }
      }
    }
  }
  if (out.left == null && opts.search) out.left = await accountLeft();
  await setJson(LAST_RUN, out);
  return out;
}

/** For System health: the last run, plainly. Never "down": a cap is a plan, not an outage. */
export async function healthLine(): Promise<{ state: "ok" | "off"; detail: string }> {
  const s = await settings();
  const r = await getJson<RunResult | null>(LAST_RUN, null);
  const used = Number((await storage.getSetting(weekKey())) || 0) || 0;
  const sw = s.launch === "off" ? "switched off" : s.launch === "list" ? `on for ${s.emails.length} account${s.emails.length === 1 ? "" : "s"}` : "on for everyone";
  if (!r) return { state: s.launch === "off" ? "off" : "ok", detail: `Not run yet · ${sw} · searching ${s.auto ? "on" : "off"}` };
  const when = new Date(r.at).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const bits = [`Last run ${when} ET: ${r.searched} searched, ${r.fresh} still fresh${r.failed ? `, ${r.failed} failed` : ""}`];
  if (r.capHit) bits.push(`weekly cap hit, ${r.skipped} kept last week's results`);
  else if (r.stopped) bits.push(`stopped: ${r.stopped}${r.skipped ? ` (${r.skipped} waiting)` : ""}`);
  bits.push(`${used} of ${s.weeklyCap} this week`, sw, `searching ${s.auto ? "on" : "off"}`);
  return { state: "ok", detail: bits.join(" · ") };
}

// ---- Match, score, pitch ------------------------------------------------------------------------

const MILITARY = /\b(veteran|veterans|military|army|navy|marine|marines|air force|coast guard|national guard|service ?members?|active duty|va loan|gi bill|first responders?|milspouse|military spouse)\b/i;
const STOP = new Set(["and", "the", "for", "with", "your", "you", "our", "of", "to", "in", "on", "a", "an", "life", "after", "how", "what", "about", "from", "who", "are", "new"]);
/** Words every ad to this audience uses: they say nothing about fit. */
const GENERIC = new Set(["veteran", "military", "discount", "service", "servicemember", "family", "families", "hero", "america", "american", "usa", "thank", "thanks", "free", "sale", "deal", "offer", "save", "shop", "today", "help", "support", "community", "member", "honor", "proud", "owned", "first", "responder", "active", "duty", "spouse"].map((w) => w.replace(/s$/, "")));
const stem = (w: string) => (w.length > 4 ? w.replace(/(ies)$/, "y").replace(/(es|s)$/, "") : w);
const tokens = (s: string) => new Set(normWords(s).split(" ").filter((w) => w.length > 2 && !STOP.has(w)).map(stem).filter((w) => !GENERIC.has(w)));
/** A brand shows only when its ad's own words match the show's topics this much. */
export const MIN_FIT = 2;

type Scored = { b: BrandAd; score: number; fit: number; topics: Topic[] };
/**
 * Each advertiser's ad words against every topic of the show: a word of the topic's name counts 2, one of its
 * keywords 1, each counted once. The search phrase that found the ad counts for nothing (every ad it found has
 * it), nor do words every ad to this audience uses. Below MIN_FIT the brand is left out: fewer than ten
 * brands beat weak ones.
 */
export function score(topics: Topic[], cache: Map<string, TermCache>): Scored[] {
  const maxEp = Math.max(1, ...topics.map((t) => t.episodes.length));
  const brands = new Map<string, BrandAd>();
  // One advertiser found by two phrases: its ads from both are read together.
  for (const t of topics.slice(0, MAX_TERMS_PER_SHOW)) for (const b of cache.get(t.search)?.brands ?? []) {
    const had = brands.get(b.id);
    if (!had) { brands.set(b.id, { ...b }); continue; }
    had.blob = `${had.blob} ${b.blob}`.slice(0, 3000);
    had.adsRunning = Math.max(had.adsRunning, b.adsRunning);
    had.active = had.active || b.active;
    if (!had.text && b.text) { had.text = b.text; had.imageUrl = b.imageUrl; had.adLibraryUrl = b.adLibraryUrl || had.adLibraryUrl; }
    if (!had.website) had.website = b.website;
    if (!had.logoUrl) had.logoUrl = b.logoUrl;
  }
  const out: Scored[] = [];
  for (const b of Array.from(brands.values())) {
    const ad = tokens(`${b.name} ${b.blob}`);
    let score = 0, fit = 0;
    const hit: { t: Topic; pts: number }[] = [];
    for (const t of topics) {
      const nameW = tokens(t.name);
      const keyW = new Set(Array.from(tokens((t.keywords ?? []).join(" "))).filter((w) => !nameW.has(w)));
      let pts = 0;
      for (const w of Array.from(nameW)) if (ad.has(w)) pts += 2;
      for (const w of Array.from(keyW)) if (ad.has(w)) pts += 1;
      if (!pts) continue;
      hit.push({ t, pts });
      fit += pts;
      score += pts * 10 * (1 + t.episodes.length / maxEp);
    }
    if (fit < MIN_FIT) continue;
    score += Math.min(10, b.adsRunning) * 0.6 + (b.active ? 2 : 0) + (MILITARY.test(b.blob) ? 3 : 0);
    out.push({ b, score, fit, topics: hit.sort((x, y) => y.pts - x.pts || y.t.episodes.length - x.t.episodes.length).map((h) => h.t) });
  }
  return out.sort((a, b) => b.score - a.score || b.b.adsRunning - a.b.adsRunning || a.b.name.localeCompare(b.b.name));
}

const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const andList = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
export function fitReason(topics: Topic[]): string {
  const top = topics.slice(0, 2);
  const eps = new Set(top.flatMap((t) => t.episodes)).size;
  return `You talk about ${andList(top.map((t) => lowerFirst(t.name)))} in ${eps} episode${eps === 1 ? "" : "s"}`;
}

export type Facts = { downloads30: number | null; episodes: number | null; cadence: string | null };
/** "every week" from the gaps between the last ten episodes; nothing if it's irregular or the show has paused. */
export function cadenceOf(dates: string[]): string | null {
  const t = dates.map((d) => Date.parse(d)).filter((n) => Number.isFinite(n)).sort((a, b) => b - a).slice(0, 10);
  if (t.length < 3 || Date.now() - t[0] > 60 * DAY) return null;
  const gaps = t.slice(1).map((x, i) => (t[i] - x) / DAY).sort((a, b) => a - b);
  const med = gaps[Math.floor(gaps.length / 2)];
  return med <= 9 ? "every week" : med <= 17 ? "every two weeks" : med <= 40 ? "every month" : null;
}

/** The show's real numbers. Anything we can't count is null, and the pitch leaves its line out. */
async function factsOf(email: string, rssUrl: string): Promise<Facts> {
  const hosted = (await hostedAsStats(email).catch(() => []))[0];
  if (hosted) {
    const dates = hosted.data.episodes.map((e) => e.published);
    return { downloads30: hosted.data.total > 0 ? hosted.data.total : null, episodes: dates.length || null, cadence: cadenceOf(dates) };
  }
  // Not hosted here: the feed for the count and cadence (kept a day), and a connected host's daily downloads when they cover 30 days.
  let feed = await getJson<{ at: string; url: string; count: number; dates: string[] } | null>(feedKey(email), null);
  if (rssUrl && (!feed || feed.url !== rssUrl || Date.now() - Date.parse(feed.at) > DAY)) {
    try { const f = await readFeed(rssUrl); feed = { at: now(), url: rssUrl, count: f.items.length, dates: f.items.map((i) => i.published).filter(Boolean).slice(0, 40) }; await setJson(feedKey(email), feed); } catch { /* feed down: no count */ }
  }
  let downloads30: number | null = null;
  try {
    const fwd = await forwardedSources(email);
    for (const r of await storage.listPodcastStats(email)) {
      if (fwd(r)) continue;
      let d: { unit?: string; series?: { date: string; count: number }[] } = {};
      try { d = JSON.parse(r.data || "{}"); } catch { continue; }
      const series = (d.series ?? []).filter((x) => x?.date);
      if (d.unit !== "downloads" || !series.length) continue;
      const last = Date.parse(series[series.length - 1].date), first = Date.parse(series[0].date);
      if (!(Date.now() - last <= 3 * DAY && last - first >= 29 * DAY)) continue; // must cover the whole 30 days
      const sum = series.filter((x) => last - Date.parse(x.date) < 30 * DAY).reduce((a, x) => a + (Number(x.count) || 0), 0);
      if (sum > 0) downloads30 = Math.max(downloads30 ?? 0, sum);
    }
  } catch { /* no connected numbers */ }
  return { downloads30, episodes: feed?.count || null, cadence: feed ? cadenceOf(feed.dates) : null };
}

type Quote = { text: string; number: number | null; title: string };
/** Eighth-grade words, the show's real numbers only. The podcaster sends it from their own email. */
export function pitchFor(p: { brand: string; show: string; host: string; audience: string; topics: string[]; quote: Quote | null; facts: Facts }): { subject: string; body: string } {
  const first = p.host.trim().split(/\s+/)[0] ?? "";
  const lines: string[] = [`Hi ${p.brand} team,`, ""];
  lines.push(`${first ? `My name is ${first}, and I host ${p.show}.` : `I host ${p.show}.`}${p.audience ? ` It's a podcast for ${lowerFirst(p.audience)}.` : ""}`, "");
  lines.push(`I saw your ads on Facebook and Instagram. I think my listeners are the people you want to reach.${p.topics.length ? ` On the show, we talk about ${andList(p.topics.map(lowerFirst))}.` : ""}`);
  if (p.quote) lines.push("", `${p.quote.number ? `In episode ${p.quote.number}, "${p.quote.title}"` : `In "${p.quote.title}"`}, we said: "${p.quote.text}"`);
  const nums: string[] = [];
  if (p.facts.downloads30) nums.push(`${p.facts.downloads30.toLocaleString("en-US")} downloads in the last 30 days`);
  if (p.facts.episodes) nums.push(`${p.facts.episodes.toLocaleString("en-US")} episodes${p.facts.cadence ? `, with a new one ${p.facts.cadence}` : ""}`);
  else if (p.facts.cadence) nums.push(`A new episode ${p.facts.cadence}`);
  if (nums.length) lines.push("", "Here are my show's numbers:", ...nums.map((n) => `- ${n}`));
  lines.push("", "Would you like to sponsor an episode? I can read your ad in my own words, so it sounds like me. Just reply, and I'll send dates and prices.", "", "Thank you,");
  if (first) lines.push(first);
  lines.push(p.show);
  return { subject: `A podcast sponsorship idea for ${p.brand}`, body: lines.join("\n") };
}

// ---- The payload ----------------------------------------------------------------------------------

export async function payload(email: string, opts: { ignoreSwitch?: boolean } = {}) {
  await schemaIsReady();
  const s = await settings();
  if (!opts.ignoreSwitch && !isOn(s, email)) return { on: false };
  const profile = await storage.getProfileByEmail(email);
  const [show] = await db.select({ title: hostedShows.title, artwork: hostedShows.artworkUrl }).from(hostedShows)
    .where(sql`lower(${hostedShows.email}) = ${email}`).orderBy(hostedShows.archivedAt, hostedShows.id).limit(1);
  const title = show?.title?.trim() || profile?.podcastName?.trim() || "your show";
  const st = await topicsState(email);
  const base = { on: true, show: { title, artwork: show?.artwork || "" }, transcribed: st.done.length, needed: NEEDED, audience: st.topics?.audience ?? "", lastUpdated: null as string | null };
  const left = NEEDED - st.done.length;
  if (st.done.length < NEEDED) return { ...base, state: "transcripts", message: `We find brands from what you talk about on your show. ${left === NEEDED ? "Once 3 episodes are transcribed" : `${left} more episode${left === 1 ? "" : "s"} to transcribe`}, and we'll start.`, topics: [], brands: [] };
  if (st.stale) await startBuild(email);
  const t = st.topics;
  if (!t) return { ...base, state: "reading", message: "We're reading your episodes to find your topics. This takes about a minute.", topics: [], brands: [] };
  const ep = (key: string) => ({ key, number: t.episodes[key]?.number ?? null, title: t.episodes[key]?.title ?? "" });
  const topics = t.topics.map((x) => ({ name: x.name, count: x.episodes.length, episodes: x.episodes.map(ep), quotes: x.quotes.map((q) => ({ text: q.text, number: ep(q.key).number, title: ep(q.key).title })) }));
  const cache = await cachedTerms(t.topics.slice(0, MAX_TERMS_PER_SHOW).map((x) => x.search));
  if (!cache.size) return { ...base, state: "searching", message: "We're looking for brands that fit your topics. Check back in a day or two.", topics, brands: [] };
  const lastUpdated = Array.from(cache.values()).map((c) => c.at).sort().pop() ?? null;
  const top = score(t.topics, cache).slice(0, 10);
  if (!top.length) return { ...base, lastUpdated, state: "none", message: "We didn't find brands advertising on your topics yet. We look again every week.", topics, brands: [] };
  const pitched = await getJson<Record<string, string>>(pitchedKey(email), {});
  const facts = await factsOf(email, profile?.rssUrl ?? "");
  const brands = top.map(({ b, topics: ts }) => {
    const q = ts.flatMap((x) => x.quotes)[0];
    const quote = q ? { text: q.text, number: ep(q.key).number, title: ep(q.key).title } : null;
    return {
      id: b.id, name: b.name, fit: fitReason(ts), topics: ts.map((x) => x.name), adsRunning: b.adsRunning, active: b.active,
      ad: { text: b.text, imageUrl: b.imageUrl, adLibraryUrl: b.adLibraryUrl || b.pageUrl }, pageUrl: b.pageUrl, facebookUrl: b.facebookUrl, logoUrl: b.logoUrl, website: b.website,
      quote, pitchedAt: pitched[b.id] ?? null,
      pitch: pitchFor({ brand: b.name, show: title, host: profile?.hostName ?? "", audience: t.audience, topics: ts.slice(0, 2).map((x) => x.name), quote, facts }),
    };
  });
  return { ...base, lastUpdated, state: "ready", message: "", topics, brands };
}

// ---- Routes ---------------------------------------------------------------------------------------

export function registerBrandsFit(app: Express, requireAdmin: RequestHandler) {
  const me = (req: Parameters<typeof getSessionEmail>[0]) => (getSessionEmail(req) ?? "").trim().toLowerCase();
  const platformOnly: RequestHandler = (req, res, next) =>
    (req as { studioHost?: unknown }).studioHost || (req as { eventAdmin?: unknown }).eventAdmin ? res.status(403).json({ message: "Admins only." }) : next();
  const fail = (res: Parameters<RequestHandler>[1], e: unknown) => { console.warn("Brands fit:", (e as Error).message); res.status(500).json({ message: "Couldn't load brands just now." }); };

  app.get("/api/host/brands-fit", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try { res.json(await payload(me(req))); } catch (e) { fail(res, e); }
  });

  app.post("/api/host/brands-fit/pitched", requireHostSession, async (req, res) => {
    const email = me(req);
    if (!isOn(await settings(), email)) return res.status(404).json({ message: "Not available yet." });
    const id = String(req.body?.id ?? "").trim().slice(0, 80);
    if (!/^(fb:\d+|name:[a-z0-9-]+)$/.test(id)) return res.status(400).json({ message: "Which brand?" });
    const map = await getJson<Record<string, string>>(pitchedKey(email), {});
    if (req.body?.pitched === false) delete map[id];
    else map[id] = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    await setJson(pitchedKey(email), map);
    res.json({ id, pitchedAt: map[id] ?? null });
  });

  app.get("/api/admin/brands-fit", requireAdmin, platformOnly, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const email = String(req.query.email ?? "").trim().toLowerCase();
    if (!email) return res.status(400).json({ message: "Which account (email)?" });
    try { res.json({ ...(await payload(email, { ignoreSwitch: true })), settings: await settings() }); } catch (e) { fail(res, e); }
  });

  app.get("/api/admin/brands-fit/plan", requireAdmin, platformOnly, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try { res.json(await plan(String(req.query.email ?? "").trim() || undefined)); } catch (e) { fail(res, e); }
  });

  app.post("/api/admin/brands-fit/run", requireAdmin, platformOnly, async (req, res) => {
    if (req.body?.go !== true) return res.status(400).json({ message: "Check GET /api/admin/brands-fit/plan first, then send { go: true }." });
    try { res.json(await run({ only: String(req.body?.email ?? "").trim() || undefined, search: true })); } catch (e) { fail(res, e); }
  });

  app.put("/api/admin/brands-fit/settings", requireAdmin, platformOnly, async (req, res) => {
    const cur = await settings();
    const b = req.body ?? {};
    const next: Settings = {
      launch: b.launch === "off" || b.launch === "list" || b.launch === "all" ? b.launch : cur.launch,
      emails: Array.isArray(b.emails) ? b.emails.map((e: unknown) => String(e).trim().toLowerCase()).filter((e: string) => /@/.test(e)).slice(0, 200) : cur.emails,
      weeklyCap: Number.isFinite(Number(b.weeklyCap)) ? Math.max(0, Math.min(200, Math.round(Number(b.weeklyCap)))) : cur.weeklyCap,
      auto: typeof b.auto === "boolean" ? b.auto : cur.auto,
    };
    await setJson(SETTINGS, next);
    res.json(next);
  });

  // Daily: topics for accounts with a new transcript (Claude only). Searching only when `auto` is on, inside the cap.
  app.get("/api/cron/brands-fit", async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (secret && (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "") !== secret) return res.status(401).json({ message: "Not authorised." });
    const s = await settings();
    if (s.launch === "off" && !s.auto) return res.json({ skipped: "switched off" });
    try { res.json(await run({ search: s.auto })); } catch (e) { fail(res, e); }
  });
}
