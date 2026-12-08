// Brands that fit your show (Andrew, 3 Dec 2026: "Yes, build it").
//
// 1. Topics: Claude reads the account's latest transcribed episodes (Ask my show's show_transcripts, read only)
//    once per new transcript, and gives topics (with the episodes that cover them), the audience, and short
//    quotes. A quote is kept only if its words are really in that episode's transcript.
// 2. Searches: every topic carries a short ad-library phrase. Phrases are shared by every show, and one phrase
//    is searched once for all of them (SerpApi meta_ad_library, the same as Prospects), kept 7 days.
//    Budget: a weekly cap (40 to start), and no search at all once the account has 150 or fewer left
//    (account.json is free and read before every search). Never a retry, never a loop.
// 3. Match: each advertiser (labelled once by Claude; paid claims help and lead-gen pages are never shown) is scored against the show's topics for a shortlist of 40 (cheap, words only), then
//    Claude picks up to 10 from it, each with the show topic it fits (PM, 3 Dec: weights alone kept trading one
//    wrong brand for another). Its answer is checked against the shortlist and the topics; on a failed call the
//    last saved pick stays. The list is steady: at most 3 new brands a week, and a pitched brand stays while it advertises.
// 4. A pitch the podcaster sends from their own email, built only from the show's real numbers.
// 5. The long list (Andrew, 4 Dec: "We need more brands… Maybe 100"): accounts in settings.wide get about 20
//    search phrases (Claude writes the extras), up to 100 brands picked 50 candidates to a call, 15 of a kind,
//    30 new a week, paged 10 at a time (GET ?offset=&limit=). Every other show keeps its 10.
//
// Behind a launch switch (brandfit:settings, off). Nothing here ever sends anything.
import type { Express, RequestHandler } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { waitUntil } from "@vercel/functions";
import { createHash } from "node:crypto";
import { db, storage, schemaIsReady } from "./storage.js";
import { requireHostSession, getSessionEmail } from "./session.js";
import { serpApiKey } from "./prospects.js";
import { hostedAsStats, forwardedSources, readFeed } from "./hosting.js";
import { discoveryCache, hostedEpisodes, showTranscripts } from "../shared/schema.js";
import { mainShowOf } from "./mainShow.js";

const now = () => new Date().toISOString();
const DAY = 24 * 3600_000;
export const NEEDED = 3;
const MAX_EPISODES = 8;
const MAX_TERMS_PER_SHOW = 8;
export const FLOOR = 150;
const SETTINGS = "brandfit:settings";
const LAST_RUN = "brandfit:last-run";
const topicsKey = (email: string) => `brandfit:topics:${email}`;
const pitchedKey = (email: string) => `brandfit:pitched:${email}`;
const buildingKey = (email: string) => `brandfit:building:${email}`;
const feedKey = (email: string) => `brandfit:feed:${email}`;
const termKey = (term: string) => `brandfit:meta:US:${term}`;
const labelKey = (id: string) => `brandfit:label:${id}`;
const LABELING = "brandfit:labeling";
const pickKey = (email: string) => `brandfit:pick:${email}`;
const pickingKey = (email: string) => `brandfit:picking:${email}`;
/** The week's search count, keyed by its Monday (UTC). */
export function weekKey(d = new Date()): string {
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  m.setUTCDate(m.getUTCDate() - ((m.getUTCDay() + 6) % 7));
  return `brandfit:week:${m.toISOString().slice(0, 10)}`;
}
export const normTerm = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
const normWords = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[^a-z0-9']+/g, " ").replace(/\s+/g, " ").trim();

/**
 * Text that's safe to send to Claude: no half emoji (a cut like slice(0, 350) can split one, and Anthropic refused the
 * whole label batch on 4 Dec: "unexpected end of hex escape"), and no control characters but line breaks and tabs.
 */
export const forClaude = (s: string) => s
  .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");

async function getJson<T>(key: string, blank: T): Promise<T> {
  try { const v = await storage.getSetting(key); return v ? (JSON.parse(v) as T) : blank; } catch { return blank; }
}
const setJson = (key: string, v: unknown) => storage.setSetting(key, JSON.stringify(v));

// ---- Settings and the launch switch --------------------------------------------------------------

export type Settings = { launch: "off" | "list" | "all"; emails: string[]; weeklyCap: number; auto: boolean; wide: string[] };
const DEFAULTS: Settings = { launch: "off", emails: [], weeklyCap: 40, auto: false, wide: [] };
export async function settings(): Promise<Settings> {
  const s = await getJson<Partial<Settings>>(SETTINGS, {});
  return {
    launch: s.launch === "list" || s.launch === "all" ? s.launch : "off",
    emails: Array.isArray(s.emails) ? s.emails.map((e) => String(e).trim().toLowerCase()).filter(Boolean) : [],
    weeklyCap: Number.isFinite(Number(s.weeklyCap)) ? Math.max(0, Math.min(200, Math.round(Number(s.weeklyCap)))) : DEFAULTS.weeklyCap,
    auto: s.auto === true,
    wide: Array.isArray(s.wide) ? s.wide.map((e) => String(e).trim().toLowerCase()).filter(Boolean) : [],
  };
}
const isOn = (s: Settings, email: string) => s.launch === "all" || (s.launch === "list" && s.emails.includes(email));
/**
 * The long list (Andrew, 4 Dec): about 20 search phrases a show, up to 100 brands. Extra phrases are searched every 28
 * days and their brands kept 35; the pick reads 50 candidates to a call and keeps up to 40 from each.
 */
export const WIDE = { size: 100, terms: 20, perKind: 15, newPerWeek: 30, shortlist: 200, batch: 50, perBatch: 40, keepDays: 35, refreshDays: 28 };
const isWide = (s: Settings, email: string) => s.wide.includes(email);

// ---- Topics ---------------------------------------------------------------------------------------

type Line = [number, number, string, string];
/** keywords: words an ad about this topic would use; the ad's own words are matched against them (not the search phrase). */
/** phrase: the name as it reads mid-sentence, proper nouns kept ("Navajo heritage", "sleep and PTSD"; PM, 4 Dec). */
/** more: the long list's extra search phrases for this topic (Claude, once per topics read). */
export type Topic = { name: string; phrase?: string; search: string; more?: string[]; keywords?: string[]; episodes: string[]; quotes: { key: string; text: string }[] };
export type Topics = { sig: string; at: string; audience: string; audienceTried?: boolean; phrasesTried?: boolean; moreTried?: boolean; topics: Topic[]; episodes: Record<string, { number: number | null; title: string }> };

/** The account's done transcripts, newest first (ids and titles only). */
async function doneTranscripts(email: string) {
  // An account hosting more than one show is read from its main show only (PM, 8 Dec: Riccoh's topics could come from
  // Devil Dawg). An account with one show, or none (a feed), is read as before, so its topics aren't read again.
  const shows = Number(one(await db.execute(sql`SELECT count(*) AS n FROM hosted_shows WHERE lower(email) = ${email}`))?.n ?? 0);
  const main = shows > 1 ? await mainShowOf(email) : null;
  return db.select({ id: showTranscripts.id, key: showTranscripts.episodeKey, title: showTranscripts.title, publishedAt: showTranscripts.publishedAt })
    .from(showTranscripts)
    .where(and(
      sql`lower(${showTranscripts.email}) = ${email}`, eq(showTranscripts.status, "done"),
      main ? sql`${showTranscripts.episodeKey} IN (SELECT 'hosted:' || he.id FROM hosted_episodes he WHERE he.show_id = ${main.id})` : sql`TRUE`,
    ))
    .orderBy(desc(showTranscripts.publishedAt), desc(showTranscripts.id));
}
const one = (r: unknown) => ((Array.isArray(r) ? r : (r as { rows?: unknown[] })?.rows ?? []) as Record<string, unknown>[])[0];
/** v2 (3 Dec): advertiser-shaped search phrases; topics read before it are read again once. */
const SIG_V = "v2:";
const sigOf = (rows: { id: number }[]) => SIG_V + rows.slice(0, MAX_EPISODES).map((r) => r.id).sort((a, b) => a - b).join(",");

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
    max_tokens: 8000,
    system: `You read a podcast's episode transcripts so we can find sponsors that fit the show. Return JSON only:
{"audience":"…","topics":[{"name":"…","phrase":"…","search":"…","keywords":["…"],"episodes":["E1"],"quotes":[{"ep":"E1","text":"…"}]}]}
- audience: who listens, as a short noun phrase with no period, under 15 words (e.g. "veterans and military families starting a business").
- topics: 6 to 8 subjects the show really talks about, the most covered first. name: 1 to 4 plain words. episodes: every episode id that talks about it.
- phrase: the same words as name, written the way they read in the middle of a sentence: lower case, but names of people, places, peoples, languages and acronyms keep their capitals ("Navajo heritage", "sleep and PTSD", "GI Bill").
- search: 2 to 4 words for what a company would SELL these listeners on this topic: a product, a service or a kind of business, the way it reads in an ad. Good: "veteran PTSD treatment", "veteran careers", "veteran owned", "VA home loan", "military history tours", "CPAP machines". Wrong: the subject itself or anything that finds books, stories or films ("combat stories", "military history", "military training"). Never a person's name or the show's name.
- keywords: 4 to 10 single words a company's ad would use if its product really fits this topic (for sleep: "sleep", "insomnia", "mattress", "cpap", "nightmares"). Specific words only: never "veteran", "military", "discount", "service" or "family".
- quotes: 0 to 2 per topic, copied word for word from the transcript of that episode, 8 to 30 words, something a sponsor would like to hear. No changes, no "…".`,
    messages: [{ role: "user", content: forClaude(doc) }],
  });
  const raw = out.content.filter((c) => c.type === "text").map((c) => (c as { text: string }).text).join("");
  // A cut-off answer is no answer: nothing is saved, and the next visit or run reads again.
  if (out.stop_reason === "max_tokens") throw new Error(`topics answer cut off at ${raw.length} characters`);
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
    topics.push({ name, ...phraseOf(name, t?.phrase), search, keywords, episodes: eps, quotes });
  }
  if (!topics.length) throw new Error(`no topics in the answer (${out.stop_reason}, ${raw.length} characters)`);
  let audience = cleanAudience(j.audience);
  if (!audience) audience = await audienceOnly(use.map((r) => r.title), topics.map((x) => x.name), use.slice(0, 2).map((r) => (text.get(r.id) ?? "").slice(0, 3000))).catch(() => "");
  const result: Topics = { sig: sigOf(done), at: now(), audience, audienceTried: true, phrasesTried: true, topics: topics.slice(0, MAX_TERMS_PER_SHOW), episodes };
  await setJson(topicsKey(email), result);
  return result;
}

const cleanAudience = (v: unknown) => String(v ?? "").trim().replace(/\.$/, "").slice(0, 140);

/** The audience alone, when the topics answer left it out (PM, 3 Dec: the pitch's "It's a podcast for…" line). */
async function audienceOnly(titles: string[], topicNames: string[], samples: string[]): Promise<string> {
  const out = await new Anthropic().messages.create({
    model: "claude-sonnet-5",
    max_tokens: 200,
    system: `Who listens to this podcast? Answer with JSON only: {"audience":"…"}, a short noun phrase with no period, under 15 words (e.g. "veterans and military families starting a business"). Only from what's given.`,
    messages: [{ role: "user", content: forClaude(`Episodes: ${titles.join("; ")}\nTopics: ${topicNames.join("; ")}\n\n${samples.join("\n[…]\n")}`) }],
  });
  const raw = out.content.filter((c) => c.type === "text").map((c) => (c as { text: string }).text).join("");
  try { return cleanAudience((JSON.parse((raw.match(/\{[\s\S]*\}/) ?? ["{}"])[0]) as { audience?: unknown }).audience); } catch { return ""; }
}

/** Topics read before the audience retry existed, with no audience: fill just that (the topics stay as they are). */
async function fillAudience(email: string, t: Topics): Promise<Topics> {
  if (t.audience || t.audienceTried) return t;
  const keys = Object.keys(t.episodes);
  const rows = keys.length ? await db.select({ id: showTranscripts.id, key: showTranscripts.episodeKey, lines: showTranscripts.lines }).from(showTranscripts)
    .where(and(sql`lower(${showTranscripts.email}) = ${email}`, inArray(showTranscripts.episodeKey, keys.slice(0, 2)))) : [];
  const audience = await audienceOnly(keys.map((k) => t.episodes[k].title), t.topics.map((x) => x.name), rows.map((r) => textOf(r.lines).slice(0, 3000))).catch(() => "");
  const next = { ...t, audience, audienceTried: true };
  await setJson(topicsKey(email), next);
  return next;
}

/** A phrase is kept only when it's the name's own words, with only the capitals changed. */
const phraseOf = (name: string, v: unknown): { phrase?: string } => {
  const phrase = String(v ?? "").trim().replace(/[.\s]+$/, "");
  return phrase && phrase !== name && normWords(phrase) === normWords(name) ? { phrase } : {};
};

/** Topics read before phrases existed: one small call for just the phrases (the topics stay as they are). */
export async function fillPhrases(email: string, t: Topics): Promise<Topics> {
  if (t.phrasesTried || !t.topics.length) return t;
  const out = await new Anthropic().messages.create({
    model: "claude-sonnet-5",
    max_tokens: 600,
    system: `Write each topic name the way it reads in the middle of a sentence: lower case, but names of people, places, peoples, languages and acronyms keep their capitals ("Navajo heritage", "sleep and PTSD", "GI Bill"). Same words, same order. Return JSON only: {"phrases":["…"]}, one per name, in order.`,
    messages: [{ role: "user", content: forClaude(t.topics.map((x) => x.name).join("\n")) }],
  });
  const raw = out.content.filter((c) => c.type === "text").map((c) => (c as { text: string }).text).join("");
  let list: unknown[] = [];
  try { const j = JSON.parse((raw.match(/\{[\s\S]*\}/) ?? ["{}"])[0]) as { phrases?: unknown }; list = Array.isArray(j.phrases) ? j.phrases : []; } catch { list = []; }
  const next: Topics = { ...t, phrasesTried: true, topics: t.topics.map((x, i) => ({ ...x, ...phraseOf(x.name, list[i]) })) };
  await setJson(topicsKey(email), next);
  return next;
}

/**
 * The long list's extra phrases (Claude only, no search): about 12 more across the topics, each a different kind of
 * product from the topic's own phrase, and more ad words per topic so what they find can match. Once per topics read.
 */
export async function fillMore(email: string, t: Topics): Promise<Topics> {
  if (t.moreTried || !t.topics.length) return t;
  const out = await new Anthropic().messages.create({
    model: "claude-sonnet-5",
    max_tokens: 3000,
    system: `You find more sponsors for a podcast. You get its audience and topics, each with the search phrase and ad words already used. Give more for each topic. Return JSON only:
{"topics":[{"name":"…","searches":["…"],"keywords":["…"]}]}
- name: copied exactly from the topic names given.
- searches: 12 phrases in all across the topics, more for topics with more episodes, at most 3 for one topic. Each is 2 to 4 words for what a company would SELL these listeners on this topic: a product, a service or a kind of business, the way it reads in an ad. Each a different kind of product from the phrase already used and from each other. Good: "veteran PTSD treatment", "CPAP machines", "VA home loan", "veteran owned coffee". Wrong: the subject itself or anything that finds books, stories or films. Never a person's name or the show's name.
- keywords: 4 to 8 more single words a company's ad would use if its product really fits this topic. Specific words only: never "veteran", "military", "discount", "service" or "family".`,
    messages: [{ role: "user", content: forClaude(`<show audience="${attr(t.audience)}">\n${t.topics.map((x) => `<topic name="${attr(x.name)}" episodes="${x.episodes.length}" search="${attr(x.search)}" keywords="${attr((x.keywords ?? []).join(", "))}" />`).join("\n")}\n</show>`) }],
  });
  if (out.stop_reason === "max_tokens") throw new Error("more phrases answer cut off");
  const raw = out.content.filter((c) => c.type === "text").map((c) => (c as { text: string }).text).join("");
  let list: Record<string, unknown>[] = [];
  try { const j = JSON.parse((raw.match(/\{[\s\S]*\}/) ?? ["{}"])[0]) as { topics?: unknown }; list = Array.isArray(j.topics) ? (j.topics as Record<string, unknown>[]) : []; } catch { list = []; }
  const by = new Map(list.map((r) => [String(r?.name ?? "").trim().toLowerCase(), r]));
  const seen = new Set(t.topics.map((x) => x.search));
  const topics = t.topics.map((x) => {
    const r = by.get(x.name.trim().toLowerCase());
    const more: string[] = [];
    for (const v of Array.isArray(r?.searches) ? r.searches : []) {
      const term = normTerm(String(v));
      if (term.split(" ").length < 2 || seen.has(term) || more.length >= 3) continue;
      seen.add(term);
      more.push(term);
    }
    const kw = (Array.isArray(r?.keywords) ? r.keywords : []).map((k) => normWords(String(k))).filter((k) => k.length > 2 && !k.includes(" ") && !GENERIC.has(stem(k)));
    return { ...x, more, keywords: Array.from(new Set([...(x.keywords ?? []), ...kw])).slice(0, 20) };
  });
  const next: Topics = { ...t, moreTried: true, topics };
  await setJson(topicsKey(email), next);
  return next;
}

/** The show's search phrases: each topic's own (searched weekly), then, on the long list, the extras. */
function showTerms(t: Topics | null, wide: boolean): { term: string; main: boolean; weight: number }[] {
  const out = (t?.topics ?? []).slice(0, MAX_TERMS_PER_SHOW).map((x) => ({ term: x.search, main: true, weight: x.episodes.length }));
  if (wide) for (const x of t?.topics ?? []) for (const term of x.more ?? []) {
    if (out.length < WIDE.terms && !out.some((o) => o.term === term)) out.push({ term, main: false, weight: x.episodes.length });
  }
  return out;
}

/** Topics as stored, and whether a new transcript has landed since. */
async function topicsState(email: string) {
  const done = await doneTranscripts(email);
  const t = await getJson<Topics | null>(topicsKey(email), null);
  return { done, topics: t, stale: done.length >= NEEDED && (!t || t.sig !== sigOf(done) || !t.topics?.length) };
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
/** keep: days its brands stay in the pool (14 unless said; 35 for the long list's extras). ads/next: page 1's count and SerpApi's next-page token. */
type TermCache = { term: string; at: string; brands: BrandAd[]; keep?: number; ads?: number; next?: string };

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

// ---- What each advertiser sells (Claude, once per advertiser, shared by every show) ----------------

/**
 * PM, 3 Dec (first live run): people, groups and story ads came through on story words ("combat", "training"
 * from a novel excerpt). So each advertiser is labelled once: what kind of page it is, what it sells and to
 * whom. Only businesses (and nonprofits) with a real product or service are shown, and the fit is scored on
 * what they sell, not on the words of one ad.
 */
/**
 * claims: it charges for help with disability or benefits claims, VA, Social Security or other (PM, 4 Dec). The VA limits who may charge
 * for this, and "claim shark" companies hurt our audience: never shown, whatever the pick says. Free referral help is fine.
 * leadgen: a page that collects contact details to pass on, or "benefit information" with no real product of its own:
 * never shown either.
 */
export type Label = { kind: string; sells: string; for: string; real: boolean; national: boolean; claims?: boolean; leadgen?: boolean; v?: number; at: string };
/** Labels from before this are read again (v3, 4 Dec: the claims flag; v4: claims widened, leadgen; v5: both made narrower). */
export const LABEL_V = 5;
const SHOWN_KINDS = new Set(["business", "nonprofit"]);
export const showable = (l: Label | undefined) => !!l && l.real && !l.claims && !l.leadgen && SHOWN_KINDS.has(l.kind);
/** Why a label hides a brand ("" when it doesn't). */
export const hiddenBy = (l: Label) => (l.claims ? "claims" : l.leadgen ? "leadgen" : !l.real ? "not real" : !SHOWN_KINDS.has(l.kind) ? l.kind : "");

/** An admin's correction of a label flag, kept when labels are read again (PM, 4 Dec). */
type Override = { claims?: false; leadgen?: false; at: string };
const OVERRIDES = "brandfit:label-overrides";
async function withOverrides(m: Map<string, Label>): Promise<Map<string, Label>> {
  const o = await getJson<Record<string, Override>>(OVERRIDES, {});
  for (const [id, x] of Object.entries(o)) {
    const l = m.get(id);
    if (l) m.set(id, { ...l, ...(x.claims === false ? { claims: false } : {}), ...(x.leadgen === false ? { leadgen: false } : {}) });
  }
  return m;
}

/** Stored labels; minV 1 also gives older ones, so a page keeps its list while the pool is read again. */
async function storedLabels(ids: string[], minV = LABEL_V): Promise<Map<string, Label>> {
  const out = new Map<string, Label>();
  for (let i = 0; i < ids.length; i += 500) {
    const rows = await db.select().from(discoveryCache).where(inArray(discoveryCache.key, ids.slice(i, i + 500).map(labelKey)));
    for (const r of rows) { try { const l = JSON.parse(r.payload) as Label; if ((l.v ?? 1) >= minV) out.set(r.key.slice("brandfit:label:".length), l); } catch { /* skip */ } }
  }
  return withOverrides(out);
}

/** Labels for these advertisers: stored ones as they are, the rest from Claude (40 to a call) and stored. */
export async function labelBrands(brands: BrandAd[]): Promise<Map<string, Label>> {
  const have = await storedLabels(brands.map((b) => b.id));
  const todo = brands.filter((b) => !have.has(b.id));
  const batches: BrandAd[][] = [];
  for (let i = 0; i < todo.length; i += 40) batches.push(todo.slice(i, i + 40));
  // Three calls at a time, so a whole-pool re-read stays inside one admin request; each batch is kept as it lands.
  let next = 0;
  // A batch Claude refuses is logged and left unlabelled (tried again next time); the other batches still land.
  const worker = async () => {
    while (next < batches.length) {
      const batch = batches[next++];
      try { await labelBatch(batch, have); } catch (e) { console.warn("Brands fit labels failed:", batch.length, "advertisers,", (e as Error).message.slice(0, 200)); }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return withOverrides(have);
}

async function labelBatch(batch: BrandAd[], have: Map<string, Label>): Promise<void> {
  {
    const doc = batch.map((b, k) => `<advertiser id="A${k + 1}" page="${b.name.replace(/"/g, "'")}"${b.website ? ` site="${b.website}"` : ""}>\n${b.text.slice(0, 350)}\n</advertiser>`).join("\n");
    const out = await new Anthropic().messages.create({
      model: "claude-sonnet-5",
      max_tokens: 6000,
      system: `Each item is a Facebook page that runs ads, with one of its ads. Say what the page is and what it sells. Return JSON only:
{"labels":[{"id":"A1","kind":"business","sells":"…","for":"…","real":true,"national":true,"claims":false,"leadgen":false}]}
- kind: "business" (a company or shop selling something), "nonprofit" (a charity or program offering a service), "person" (a page in a person's own name: coach, author, influencer, politician, even if they sell something), "group" (a community group, club, fan or meme page), "government", or "media" (books, novels, stories, films, news).
- sells: what it sells or offers, in under 12 plain words ("CPAP machines and supplies", "personal injury lawyer", "fiction novels"). From the ad, not a guess.
- for: who it's for, in under 8 words ("people with sleep apnea", "older adults", "veterans").
- real: true only when it's a product or service a listener could buy or use. False for books and stories, causes, pages, events with nothing to buy.
- national: true when it sells across the US or online; false for one local shop, clinic, office or town.
- claims: true only when this brand itself charges a fee for doing claim work on any disability or benefits claim, rating or appeal: VA, Social Security or other (a claims consultant, coach, law firm or "claim shark"). Never true for a veterans' service organization (VFW, DAV, American Legion), a free referral service or a nonprofit's free help.
- leadgen: true only when the page collects people's contact details to pass on to others, or gives "benefit information" with no real product or service of its own. Never true for a nonprofit offering its own free service, a research study recruiting participants, or a company selling its own product or service.`,
      messages: [{ role: "user", content: forClaude(doc) }],
    });
    const raw = out.content.filter((c) => c.type === "text").map((c) => (c as { text: string }).text).join("");
    const m = raw.match(/\{[\s\S]*\}/);
    let j: { labels?: unknown[] } = {};
    try { j = m ? JSON.parse(m[0]) : {}; } catch { j = {}; }
    for (const l of (Array.isArray(j.labels) ? j.labels : []) as Record<string, unknown>[]) {
      const b = batch[Number(String(l?.id ?? "").replace(/^A/, "")) - 1];
      if (!b) continue;
      const kind = String(l.kind ?? "").toLowerCase();
      const label: Label = {
        kind: ["business", "nonprofit", "person", "group", "government", "media"].includes(kind) ? kind : "other",
        sells: String(l.sells ?? "").trim().slice(0, 120), for: String(l.for ?? "").trim().slice(0, 80),
        real: l.real === true, national: l.national === true, claims: l.claims === true, leadgen: l.leadgen === true, v: LABEL_V, at: now(),
      };
      have.set(b.id, label);
      const payload = JSON.stringify(label);
      await db.insert(discoveryCache).values({ key: labelKey(b.id), payload, createdAt: now() })
        .onConflictDoUpdate({ target: discoveryCache.key, set: { payload, createdAt: now() } });
    }
    // One Claude left out isn't shown, and isn't asked about again on every visit.
    for (const b of batch) if (!have.has(b.id)) {
      const label: Label = { kind: "other", sells: "", for: "", real: false, national: false, v: LABEL_V, at: now() };
      have.set(b.id, label);
      const payload = JSON.stringify(label);
      await db.insert(discoveryCache).values({ key: labelKey(b.id), payload, createdAt: now() })
        .onConflictDoUpdate({ target: discoveryCache.key, set: { payload, createdAt: now() } });
    }
  }
}

/** Every advertiser any show's searches found in the last 14 days, one row each (ads from all its searches together). */
async function pool(): Promise<{ brands: BrandAd[]; lastUpdated: string | null }> {
  const rows = await db.select().from(discoveryCache).where(sql`${discoveryCache.key} LIKE 'brandfit:meta:US:%' AND ${discoveryCache.createdAt} > ${new Date(Date.now() - WIDE.keepDays * DAY).toISOString()}`);
  const by = new Map<string, BrandAd>();
  const adAt = new Map<string, string>();
  let lastUpdated: string | null = null;
  // Newest search first, so an advertiser found by two searches shows the ad from the newest one, whatever order
  // the rows come back in (PM, 3 Dec); on the same search time, the ad with an image.
  const terms = rows.flatMap((r) => { try { return [JSON.parse(r.payload) as TermCache]; } catch { return []; } })
    .filter((c) => Date.now() - Date.parse(c.at) < (c.keep ?? 14) * DAY)
    .sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")));
  for (const c of terms) {
    if (!lastUpdated || c.at > lastUpdated) lastUpdated = c.at;
    for (const b of c.brands ?? []) {
      const had = by.get(b.id);
      if (!had) { by.set(b.id, { ...b }); adAt.set(b.id, c.at); continue; }
      had.blob = `${had.blob} ${b.blob}`.slice(0, 3000);
      had.adsRunning = Math.max(had.adsRunning, b.adsRunning);
      had.active = had.active || b.active;
      const better = b.text && (!had.text || (adAt.get(b.id) === c.at && !had.imageUrl && !!b.imageUrl));
      if (better) { had.text = b.text; had.imageUrl = b.imageUrl; had.adLibraryUrl = b.adLibraryUrl || had.adLibraryUrl; adAt.set(b.id, c.at); }
      if (!had.website) had.website = b.website;
      if (!had.logoUrl) had.logoUrl = b.logoUrl;
      if (!had.facebookUrl) had.facebookUrl = b.facebookUrl;
    }
  }
  return { brands: Array.from(by.values()), lastUpdated };
}

/** Label the pool's new advertisers in the background, once at a time. */
async function startLabel(): Promise<void> {
  const at = Date.parse((await storage.getSetting(LABELING)) || "") || 0;
  if (Date.now() - at < 5 * 60_000) return;
  await storage.setSetting(LABELING, now());
  const work = pool().then((p) => labelBrands(p.brands)).catch((e) => console.warn("Brands fit labels failed:", (e as Error).message)).finally(() => storage.setSetting(LABELING, "").catch(() => undefined));
  try { waitUntil(work); } catch { /* not on Vercel: it runs on */ }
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

/** One search, one page (up to 30 ads); with a token, the next page. Throws on anything but results or "no results". */
async function searchTerm(term: string, token?: string): Promise<{ brands: BrandAd[]; ads: number; next: string }> {
  const params = new URLSearchParams({ engine: "meta_ad_library", q: term, country: "US", active_status: "active", ad_type: "all", sort_by: "impressions_high_to_low", ...(token ? { next_page_token: token } : {}), api_key: serpApiKey() });
  const res = await fetch(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(45_000) });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.ok && typeof body.error === "string" && /hasn't returned any results|no results/i.test(body.error)) return { brands: [], ads: 0, next: "" };
  if (!res.ok || typeof body.error === "string") throw Object.assign(new Error(String(body.error ?? `SerpApi said ${res.status}`).slice(0, 200)), { status: res.status });
  const ads = (body.ads as Record<string, any>[] | undefined) ?? [];
  const pg = (body.serpapi_pagination ?? body.pagination ?? {}) as Record<string, unknown>;
  return { brands: groupAds(ads), ads: ads.length, next: typeof pg.next_page_token === "string" ? pg.next_page_token : "" };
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
  const use = new Map<string, { shows: number; weight: number; main: boolean }>();
  for (const e of emails) {
    const t = await getJson<Topics | null>(topicsKey(e), null);
    for (const x of showTerms(t, isWide(s, e))) {
      const u = use.get(x.term) ?? { shows: 0, weight: 0, main: false };
      u.shows++; u.weight = Math.max(u.weight, x.weight); u.main = u.main || x.main;
      use.set(x.term, u);
    }
  }
  const cache = await cachedTerms(Array.from(use.keys()));
  // A topic's own phrase is searched again after 7 days; the long list's extras after 28.
  const due = Array.from(use.entries())
    .filter(([term, u]) => { const c = cache.get(term); return !c || Date.now() - Date.parse(c.at) >= (u.main ? 7 : WIDE.refreshDays) * DAY; })
    .sort((a, b) => Number(!!cache.get(a[0])) - Number(!!cache.get(b[0])) || b[1].shows - a[1].shows || b[1].weight - a[1].weight)
    .map(([term]) => term);
  const usedThisWeek = Number((await storage.getSetting(weekKey())) || 0) || 0;
  const main = new Set(Array.from(use.entries()).filter(([, u]) => u.main).map(([term]) => term));
  return { terms: use.size, fresh: use.size - due.length, due, main, usedThisWeek, room: Math.max(0, s.weeklyCap - usedThisWeek) };
}

export async function plan(only?: string): Promise<Plan> {
  const s = await settings();
  const emails = await runAccounts(s, only);
  const p = await planFor(emails, s);
  const left = await accountLeft();
  const byFloor = left == null ? 0 : Math.max(0, left - FLOOR);
  return { accounts: emails.length, terms: p.terms, fresh: p.fresh, toSearch: p.due.length, weeklyCap: s.weeklyCap, usedThisWeek: p.usedThisWeek, accountLeft: left, floor: FLOOR, wouldSearch: Math.min(p.due.length, p.room, byFloor), list: p.due };
}

export type RunResult = { at: string; accounts: number; topicsRead: number; searched: number; failed: number; fresh: number; skipped: number; capHit: boolean; stopped: string; left: number | null; nextPages?: number };

/** Read topics where a transcript is new, then search what's due, inside the cap. Each phrase is tried once. */
/**
 * oneOff: an admin's one-off limit for this run instead of the weekly cap (PM, 4 Dec: 50 for the long list's first
 * searches); the floor still stops it. page2: the second page of the named phrases whose first page gave a token,
 * or, with one account and no phrases named, of that show's own phrases.
 */
export async function run(opts: { only?: string; search: boolean; maxTopics?: number; terms?: string[]; oneOff?: number; page2?: boolean }): Promise<RunResult> {
  await schemaIsReady();
  const s = await settings();
  const emails = await runAccounts(s, opts.only);
  let topicsRead = 0;
  for (const e of emails) {
    const st = await topicsState(e);
    if (!st.stale) { if (st.topics) await fillAudience(e, st.topics).then((t) => fillPhrases(e, t)).catch(() => undefined); continue; }
    if (topicsRead >= (opts.maxTopics ?? 4)) continue;
    try { if (await buildTopics(e)) topicsRead++; } catch (err) { console.warn("Brands fit topics failed:", e, (err as Error).message); }
  }
  // The long list's extra phrases (Claude only), before the plan counts them.
  for (const e of emails) {
    if (!isWide(s, e)) continue;
    const t = await getJson<Topics | null>(topicsKey(e), null);
    if (t && !t.moreTried) await fillMore(e, t).catch((err) => console.warn("Brands fit more phrases failed:", e, (err as Error).message));
  }
  const p = await planFor(emails, s);
  // An admin run can name the phrases it may search (PM, 3 Dec: six of the seven new ones); the rest wait.
  if (opts.terms && !opts.page2) { const allow = new Set(opts.terms.map(normTerm)); p.due = p.due.filter((x) => allow.has(x)); }
  const page1 = new Map<string, TermCache>();
  if (opts.page2) {
    // No phrases named: the show's own (PM, 4 Dec: nothing shows them outside the server). Only those with a token search.
    let src = opts.terms ?? [];
    if (!src.length && opts.only) for (const e of emails) src = src.concat(showTerms(await getJson<Topics | null>(topicsKey(e), null), isWide(s, e)).map((x) => x.term));
    const named = Array.from(new Set(src.map(normTerm)));
    const firsts = await cachedTerms(named);
    const seconds = await cachedTerms(named.map((x) => `${x}#p2`));
    p.due = named.filter((x) => !!firsts.get(x)?.next && !seconds.has(`${x}#p2`));
    for (const x of p.due) page1.set(x, firsts.get(x)!);
  }
  const out: RunResult = { at: now(), accounts: emails.length, topicsRead, searched: 0, failed: 0, fresh: p.fresh, skipped: 0, capHit: false, stopped: "", left: null, nextPages: 0 };
  if (!opts.search) { out.skipped = p.due.length; out.stopped = p.due.length ? "searching is off" : ""; }
  else {
    let used = p.usedThisWeek;
    for (let i = 0; i < p.due.length; i++) {
      const term = p.due[i];
      if (opts.oneOff != null ? out.searched + out.failed >= opts.oneOff : used >= s.weeklyCap) { out.capHit = true; out.skipped = p.due.length - i; out.stopped = opts.oneOff != null ? `one-off cap (${opts.oneOff})` : `weekly cap (${s.weeklyCap})`; break; }
      const left = await accountLeft();
      out.left = left;
      if (left == null) { out.skipped = p.due.length - i; out.stopped = "couldn't read searches left"; break; }
      if (left <= FLOOR) { out.skipped = p.due.length - i; out.stopped = `${left} searches left (stop at ${FLOOR})`; break; }
      used++;
      await storage.setSetting(weekKey(), String(used));
      try {
        const r = await searchTerm(term, page1.get(term)?.next);
        const key = opts.page2 ? `${term}#p2` : term;
        if (!opts.page2 && r.next) out.nextPages!++;
        const payload = JSON.stringify({ term: key, at: now(), brands: r.brands, ads: r.ads, ...(opts.page2 ? {} : { next: r.next }), ...(p.main.has(term) ? {} : { keep: WIDE.keepDays }) } satisfies TermCache);
        await db.insert(discoveryCache).values({ key: termKey(key), payload, createdAt: now() })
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
  // Read after the last search, so the number is what's left now (it was the read before the last search: 346, not 344).
  if (opts.search && (out.left == null || out.searched > 0)) out.left = await accountLeft();
  // What each new advertiser sells (Claude only; labels are kept, so each advertiser is read once).
  try { const p2 = await pool(); await labelBrands(p2.brands); } catch (err) { console.warn("Brands fit labels failed:", (err as Error).message); }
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
/** Medical, medicine, medic and paramedic are one word here, so "tactical medical gear" meets "combat medicine". Medication isn't. */
const stem = (w: string) => (/^(para)?medic(s|al|ine)?$/.test(w) ? "medic" : /^(clothing|clothes|apparel)$/.test(w) ? "apparel" : w.length > 4 ? w.replace(/(ies)$/, "y").replace(/(es|s)$/, "") : w);
const tokens = (s: string) => new Set(normWords(s).split(" ").filter((w) => w.length > 2 && !STOP.has(w)).map(stem).filter((w) => !GENERIC.has(w)));
/** Words that only count beside a stronger one: "career certification training" isn't leadership training, and
 * "women's loungewear" isn't women in service (PM, 3 Dec). */
const WEAK = new Set(["training", "group", "program", "development", "network", "women", "men"].map(stem));
/** A brand shows only when its ad's own words match the show's topics this much. */
export const MIN_FIT = 2;

type Scored = { b: BrandAd; label: Label; score: number; fit: number; topics: Topic[]; named: Topic[] };
/**
 * What each advertiser sells (its label only, never its page name: "GBRS Group Gear" isn't a support group) against
 * every topic of the show: a word of the topic's name counts 2, one of its keywords 1, each once. A topic needs at
 * least one match that isn't a WEAK word. The words of a single ad don't count (a novel's
 * excerpt says "combat"), nor do words every ad to this audience uses. People, groups, books and anything that
 * isn't a real product or service are left out, and so is any fit under MIN_FIT: fewer than ten brands beat
 * weak ones. On a tie, a real budget (more ads) and a national brand rank above a one-office local ad.
 */
export function score(topics: Topic[], brands: BrandAd[], labels: Map<string, Label>, opts: { hidden?: boolean } = {}): Scored[] {
  const maxEp = Math.max(1, ...topics.map((t) => t.episodes.length));
  const out: Scored[] = [];
  for (const b of brands) {
    const label = labels.get(b.id);
    // hidden: only the brands a label hides, scored the same way (the admin view's check on the flags).
    if (!label || (opts.hidden ? showable(label) || !label.real && label.kind === "other" && !label.sells : !showable(label))) continue;
    const offer = tokens(`${label.sells} ${label.for}`);
    let topical = 0, fit = 0;
    const hit: { t: Topic; pts: number; named: boolean }[] = [];
    for (const t of topics) {
      const nameW = tokens(t.name);
      const keyW = new Set(Array.from(tokens(`${(t.keywords ?? []).join(" ")} ${t.search}`)).filter((w) => !nameW.has(w)));
      const matched = [...Array.from(nameW), ...Array.from(keyW)].filter((w) => offer.has(w));
      if (!matched.some((w) => !WEAK.has(w))) continue;
      let pts = 0;
      for (const w of Array.from(nameW)) if (offer.has(w)) pts += 2;
      const named = pts > 0;
      for (const w of Array.from(keyW)) if (offer.has(w)) pts += 1;
      if (!pts) continue;
      hit.push({ t, pts, named });
      fit += pts;
      topical += pts * (1 + t.episodes.length / maxEp);
    }
    if (fit < MIN_FIT) continue;
    // Topic fit in steps of 5, so "a tie" is a near-equal fit; then budget and reach decide. This only orders the
    // shortlist: Claude makes the final pick.
    // A single clinic or shop counts three quarters of its fit (PM, 3 Dec): a national brand with close to the same
    // fit always ranks above it, and locals stay on the list, lower down.
    const reach = label.national ? topical : topical * 0.75;
    const score = Math.round(reach * 2) / 2 * 10 + (label.national ? 6 : 0) + Math.min(10, b.adsRunning) * 0.8 + (MILITARY.test(`${label.for} ${label.sells}`) ? 3 : 0) + (b.active ? 1 : 0);
    hit.sort((x, y) => Number(y.named) - Number(x.named) || y.pts - x.pts || y.t.episodes.length - x.t.episodes.length);
    // The fit line names only topics whose own words match what they sell; a keyword-only match counts but isn't named.
    const named = hit.filter((h) => h.named).map((h) => h.t);
    out.push({ b, label, score, fit, topics: hit.map((h) => h.t), named: named.length ? named : [hit[0].t] });
  }
  return out.sort((a, b) => b.score - a.score || Number(b.label.national) - Number(a.label.national) || b.b.adsRunning - a.b.adsRunning || a.b.name.localeCompare(b.b.name));
}

/** Two brands are the same kind of product when most of what they sell is the same words ("tactical gear and apparel"). */
function sameKind(a: Set<string>, b: Set<string>): boolean {
  const both = Array.from(a).filter((w) => b.has(w)).length;
  return both > 0 && both / new Set([...Array.from(a), ...Array.from(b)]).size > 0.5;
}
/** At most this many of one kind of product in a list (PM, 3 Dec: six tactical shops pushed out the PTSD and career brands). */
export const PER_KIND = 3;
/** The best `n`, keeping at most PER_KIND of any one kind; the rest move up in their place. Brands in `keep` always stay. */
export function varied(scored: Scored[], n = 10, keep: Set<string> = new Set(), perKind = PER_KIND): Scored[] {
  const out: { s: Scored; kind: Set<string> }[] = [];
  let room = n - scored.filter((s) => keep.has(s.b.id)).length;
  for (const s of scored) {
    const kind = tokens(s.label.sells);
    if (keep.has(s.b.id)) { out.push({ s, kind }); continue; }
    if (room <= 0) continue;
    if (out.filter((o) => sameKind(o.kind, kind)).length >= perKind) continue;
    out.push({ s, kind });
    room--;
  }
  return out.map((o) => o.s);
}

// ---- The final pick (Claude) ---------------------------------------------------------------------

/** How many scored brands Claude chooses from. */
export const SHORTLIST = 40;
export type Pick = { id: string; topic: string; why: string };
/**
 * week/weekIds: the list as it stood when this week's first new pick was made, so a week brings at most NEW_PER_WEEK
 * new brands however many times it's picked again. history: each brand's last pick (its topic), for pitched brands.
 */
type Picks = {
  sig: string; at: string; picks: Pick[]; week?: string; weekIds?: string[]; history?: Record<string, Pick>;
  /** The week of the show's first pick: no cap that week, it's still settling (PM, 4 Dec: the cap is for week-to-week change). */
  firstWeek?: string;
  /** Taken out under the health or VA-claims rules, per show (id → day, ET); kept until an admin undoes it (PM, 4 Dec). */
  removed?: Record<string, string>;
  /** Undone by an admin: never taken out again on this show. */
  restored?: string[];
  /** a74b68be's single-pick list, read once into removed. */
  out?: string[];
};
const todayET = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const removedOf = (p: Picks | null): Record<string, string> => {
  const r = { ...(p?.removed ?? {}) };
  for (const id of p?.out ?? []) r[id] ??= p!.at.slice(0, 10);
  return r;
};
/** A steadier list (PM, 4 Dec): about this many new brands a week at most. */
export const NEW_PER_WEEK = 3;

/** Changes when the show's topics or audience change, or the shortlist does (new searches, new labels). */
/** Bumped when the pick's rules change, so every show is picked again once (v2, 4 Dec: health rules before "keep last"; v3: "unproven" made concrete; v4: ketamine; v5: VSOs never charge, a recruiting trial is research). */
const PICK_V = 5;
export function pickSig(t: Topics, shortlist: Scored[], wide = false): string {
  return createHash("sha256").update(JSON.stringify([PICK_V, ...(wide ? ["wide", WIDE.size] : []),
    t.audience, t.topics.map((x) => [x.name, x.episodes.length]),
    shortlist.map((x) => [x.b.id, x.label.sells, x.label.for, x.label.national, Math.min(10, x.b.adsRunning)]),
  ])).digest("hex").slice(0, 24);
}

/** Claude's answer, checked: a known shortlist id, a topic that's really the show's (its exact name), no repeats. */
export function checkPicks(raw: unknown, t: Topics, shortlist: Scored[], max = 10): Pick[] {
  const list = Array.isArray((raw as { picks?: unknown })?.picks) ? ((raw as { picks: unknown[] }).picks) : [];
  const names = new Map(t.topics.map((x) => [x.name.trim().toLowerCase(), x.name]));
  const out: Pick[] = [];
  for (const r of list as Record<string, unknown>[]) {
    const s = shortlist[Number(String(r?.id ?? "").replace(/^C/i, "")) - 1];
    const topic = names.get(String(r?.topic ?? "").trim().toLowerCase());
    if (!s || !topic || out.some((o) => o.id === s.b.id)) continue;
    out.push({ id: s.b.id, topic, why: String(r?.why ?? "").trim().slice(0, 200) });
    if (out.length >= max) break;
  }
  return out;
}
/** Brands Claude took off the list under the health or claims rules: never put back to fill a slot. */
export function checkOut(raw: unknown, shortlist: Scored[]): string[] {
  const list = Array.isArray((raw as { out?: unknown })?.out) ? ((raw as { out: unknown[] }).out) : [];
  return list.map((r) => shortlist[Number(String(r ?? "").replace(/^C/i, "")) - 1]?.b.id).filter((x): x is string => !!x);
}

const attr = (v: unknown) => String(v ?? "").replace(/[<>"]/g, "'");
/** One Claude call: up to `max` brands (10) from the shortlist, best first. Throws on a failed or cut-off answer. */
export async function claudePick(t: Topics, shortlist: Scored[], marks: { last?: Set<string>; pitched?: Set<string>; checked?: Set<string> } = {}, o: { max?: number; perKind?: number; newPerWeek?: number } = {}): Promise<{ picks: Pick[]; out: string[] }> {
  const max = o.max ?? 10, perKind = o.perKind ?? PER_KIND, newPerWeek = o.newPerWeek ?? NEW_PER_WEEK;
  const doc = [
    `<show audience="${attr(t.audience)}">`,
    ...t.topics.map((x) => `<topic name="${attr(x.name)}" episodes="${x.episodes.length}" />`),
    `</show>`,
    ...shortlist.map((x, k) => `<brand id="C${k + 1}" name="${attr(x.b.name)}" sells="${attr(x.label.sells)}" for="${attr(x.label.for)}" national="${x.label.national ? "yes" : "no"}" ads="${x.b.adsRunning}" matches="${attr(x.named.map((n) => n.name).join("; "))}"${marks.last?.has(x.b.id) ? ' last="yes"' : ""}${marks.pitched?.has(x.b.id) ? ' pitched="yes"' : ""}${marks.checked?.has(x.b.id) ? ' checked="yes"' : ""} />`),
  ].join("\n");
  const out = await new Anthropic().messages.create({
    model: "claude-sonnet-5",
    // 3000 cut the answer off on 4 Dec (Andrew's 40+ candidates, both re-picks): room to spare now.
    max_tokens: 12000,
    system: `You choose sponsors for a podcast. You get the show's audience, its topics (with how many episodes cover each), and brands that advertise on Facebook. Choose up to ${max} brands the show could pitch, best first. Return JSON only:
{"picks":[{"id":"C1","topic":"…","why":"…"}],"out":["C7"]}
- Only brands this show's listeners would plausibly buy from or use. Leave out offers made for another audience or one unrelated profession.
- topic: the one show topic the brand fits best, copied exactly from the topic names given.
- why: one short line on why it fits this show.
- On a near-tie, a sponsor-sized or well-known brand ranks above a single local clinic or shop.
- At most ${perKind} brands that sell the same kind of product.
- Never pick a brand that charges for help with disability or benefits claims (VA, Social Security or other). Free referral help is fine. A veterans' service organization (such as the VFW, DAV or American Legion) or a free claims referral never counts as charging.
- On health and PTSD topics, choose licensed treatment providers and established programs. Never pick an unproven treatment: one offered for a condition it isn't approved or established for (e.g. hyperbaric oxygen for brain injury or PTSD), or an unproven wellness offer. A licensed, established treatment for the condition it's approved for (e.g. TMS for depression) is fine. Ketamine clinics are unproven on PTSD topics (off-label IV ketamine isn't approved for PTSD); a provider of FDA-approved esketamine is fine on a depression topic. A registered clinical trial recruiting participants is research, not an unproven treatment offer.
- The two rules above come first, even for brands marked last or pitched. Brands marked checked="yes" were checked by our team and meet them.
- Brands marked last="yes" are on the show's list now. Keep them unless a new brand is clearly better for this show. Add at most ${newPerWeek} brands that aren't marked last.
- Keep brands marked pitched="yes": the podcaster has pitched them.
- out: the ids of every brand you leave out because of the first two rules, whether or not it's marked last. [] when none.
- Fewer than ${max} is fine. Never add a brand that isn't in the list.`,
    messages: [{ role: "user", content: forClaude(doc) }],
  });
  if (out.stop_reason === "max_tokens") throw new Error(`pick answer cut off (${out.usage?.output_tokens ?? "?"} tokens)`);
  const raw = out.content.filter((c) => c.type === "text").map((c) => (c as { text: string }).text).join("");
  const m = raw.match(/\{[\s\S]*\}/);
  let j: unknown = {};
  try { j = m ? JSON.parse(m[0]) : {}; } catch { throw new Error("pick answer wasn't JSON"); }
  return { picks: checkPicks(j, t, shortlist, max), out: checkOut(j, shortlist) };
}

/** The long list: the candidates in score order, 50 to a call (side by side), up to 40 from each; one failure fails the pick. */
async function pickInBatches(t: Topics, candidates: Scored[], marks: { last?: Set<string>; pitched?: Set<string>; checked?: Set<string> }): Promise<{ picks: Pick[]; out: string[] }> {
  const chunks: Scored[][] = [];
  for (let i = 0; i < candidates.length; i += WIDE.batch) chunks.push(candidates.slice(i, i + WIDE.batch));
  const got = await Promise.all(chunks.map((c) => claudePick(t, c, marks, { max: WIDE.perBatch, perKind: WIDE.perKind, newPerWeek: WIDE.newPerWeek })));
  const picks: Pick[] = [];
  for (const g of got) for (const x of g.picks) if (!picks.some((p) => p.id === x.id)) picks.push(x);
  return { picks, out: Array.from(new Set(got.flatMap((g) => g.out))) };
}

/**
 * A steadier list (PM, 4 Dec): no more than NEW_PER_WEEK brands that weren't on the list at the week's start; a slot
 * the cap empties goes back to a brand from the last list that can still be shown. weekIds empty: the first pick, no cap.
 */
export function steady(picks: Pick[], last: Pick[], weekIds: string[], can: Set<string>, topicNames: Set<string>, max = 10, newPerWeek = NEW_PER_WEEK): Pick[] {
  if (!weekIds.length) return picks.slice(0, max);
  const before = new Set(weekIds);
  const out: Pick[] = [];
  let fresh = 0, dropped = 0;
  for (const p of picks) {
    if (!before.has(p.id)) { if (fresh >= newPerWeek) { dropped++; continue; } fresh++; }
    out.push(p);
  }
  for (const p of last) {
    if (dropped <= 0) break;
    if (out.some((o) => o.id === p.id) || !can.has(p.id) || !topicNames.has(p.topic)) continue;
    out.push(p);
    dropped--;
  }
  return out.slice(0, max);
}

/**
 * The saved pick when the shortlist hasn't changed; otherwise a new one (admin waits for it, a page view starts it
 * in the background and shows the last saved pick). null: nothing saved and no new pick yet. Claude also sees the
 * brands on the list now (and pitched ones) when they've slipped below the shortlist, so it can keep them.
 */
async function picksFor(email: string, t: Topics, scored: Scored[], pitched: Set<string>, admin: boolean, wide = false): Promise<{ picks: Pick[] | null; out: string[]; history: Record<string, Pick>; restored: string[]; error?: string }> {
  const shortlist = scored.slice(0, wide ? WIDE.shortlist : SHORTLIST);
  const saved = await getJson<Picks | null>(pickKey(email), null);
  const history = { ...(saved?.history ?? {}) };
  for (const x of saved?.picks ?? []) history[x.id] ??= x;
  const sig = pickSig(t, shortlist, wide);
  const removed = removedOf(saved);
  const restored = saved?.restored ?? [];
  const out = Object.keys(removed);
  if (saved && saved.sig === sig) return { picks: saved.picks, out, history, restored };
  const make = async () => {
    const last = saved?.picks ?? [];
    const lastIds = new Set(last.map((x) => x.id));
    const week = weekKey();
    // Picks saved before firstWeek existed were all made this week (the cap began 4 Dec), so theirs is their week.
    const firstWeek = saved?.firstWeek ?? saved?.week ?? week;
    const weekIds = firstWeek === week ? [] : saved?.week === week && saved.weekIds ? saved.weekIds : last.map((x) => x.id);
    // A brand taken out under the rules stays out of this show's picks until an admin undoes it.
    const keepIds = new Set([...Array.from(lastIds), ...Array.from(pitched), ...restored]);
    const candidates = [...shortlist, ...scored.slice(SHORTLIST).filter((x) => keepIds.has(x.b.id))].filter((x) => !removed[x.b.id]);
    const marks = { last: lastIds, pitched, checked: new Set(restored) };
    const raw = wide ? await pickInBatches(t, candidates, marks) : await claudePick(t, candidates, marks);
    raw.out = raw.out.filter((id) => !restored.includes(id));
    raw.picks = raw.picks.filter((x) => !raw.out.includes(x.id));
    for (const id of raw.out) removed[id] ??= todayET();
    // A brand taken off under the health or VA-claims rules isn't put back to fill a slot the weekly cap empties.
    const can = new Set(candidates.map((x) => x.b.id).filter((id) => !removed[id]));
    const picks = steady(raw.picks, last, weekIds, can, new Set(t.topics.map((x) => x.name)), wide ? WIDE.size : 10, wide ? WIDE.newPerWeek : NEW_PER_WEEK);
    const names = new Map(candidates.map((x) => [x.b.id, x.b.name]));
    const fresh = picks.filter((x) => !weekIds.includes(x.id)).length;
    console.log("Brands fit pick:", email, `${fresh} new this week;`, raw.out.length ? `out under the rules: ${raw.out.map((id) => names.get(id)).join(", ")};` : "", picks.map((x) => `${names.get(x.id)} (${x.topic}): ${x.why}`).join(" | "));
    for (const x of picks) history[x.id] = x;
    const keep = Object.fromEntries(Object.entries(history).slice(-300));
    // The first list is this week's starting point, so picks later this week are held to the cap too.
    await setJson(pickKey(email), { sig, at: now(), picks, removed, restored, week, firstWeek, weekIds: weekIds.length ? weekIds : picks.map((x) => x.id), history: keep } satisfies Picks);
    return { picks, out: Object.keys(removed) };
  };
  if (admin) {
    try { return { ...(await make()), history, restored }; } catch (e) { console.warn("Brands fit pick failed:", email, (e as Error).message); return { picks: saved?.picks ?? null, out, history, restored, error: (e as Error).message }; }
  }
  const at = Date.parse((await storage.getSetting(pickingKey(email))) || "") || 0;
  if (Date.now() - at > 5 * 60_000) {
    await storage.setSetting(pickingKey(email), now());
    const work = make().catch((e) => console.warn("Brands fit pick failed:", email, (e as Error).message)).finally(() => storage.setSetting(pickingKey(email), "").catch(() => undefined));
    try { waitUntil(work); } catch { /* not on Vercel: it runs on */ }
  }
  return { picks: saved?.picks ?? null, out, history, restored };
}

/** Monday of next week (UTC), as "Monday, December 7". */
export function nextMonday(d = new Date()): string {
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  m.setUTCDate(m.getUTCDate() - ((m.getUTCDay() + 6) % 7) + 7);
  return m.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
}
/** What a show waiting for its first searches is told: within a day, or next week when this week's searches are used up. */
export async function waitMessage(s: Settings): Promise<string> {
  if (!s.auto) return "We're looking for brands that fit your topics. Check back in a day or two.";
  const used = Number((await storage.getSetting(weekKey())) || 0) || 0;
  if (used >= s.weeklyCap) return `We look for new brands once a week, and this week's searches are used up. We'll look for yours next week, starting ${nextMonday()}.`;
  return "We're looking for brands that fit your topics. Check back tomorrow.";
}

const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
/** A topic inside a sentence: lower case, but acronyms keep their capitals ("civilian transition", "PTSD", "GI bill"). */
export const topicWords = (s: string) => s.trim().split(/\s+/).map((w) => (/^[A-Z0-9&]{2,}s?$/.test(w) ? w : w.toLowerCase())).join(" ");
const andList = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
/** A topic inside a sentence: Claude's phrase (proper nouns kept), else the name in lower case with acronyms kept. */
export const topicPhrase = (t: { name: string; phrase?: string }) => t.phrase || topicWords(t.name);
export function fitReason(topics: Topic[]): string {
  const top = topics.slice(0, 2);
  const eps = new Set(top.flatMap((t) => t.episodes)).size;
  return `You talk about ${andList(top.map(topicPhrase))} in ${eps} episode${eps === 1 ? "" : "s"}`;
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
/** Eighth-grade words, the show's real numbers only. The podcaster sends it from their own email. topics: as they read mid-sentence. */
export function pitchFor(p: { brand: string; show: string; host: string; audience: string; topics: string[]; quote: Quote | null; facts: Facts }): { subject: string; body: string } {
  const first = p.host.trim().split(/\s+/)[0] ?? "";
  const lines: string[] = [`Hi ${p.brand} team,`, ""];
  lines.push(`${first ? `My name is ${first}, and I host ${p.show}.` : `I host ${p.show}.`}${p.audience ? ` It's a podcast for ${lowerFirst(p.audience)}.` : ""}`, "");
  lines.push(`I saw your ads on Facebook and Instagram. I think my listeners are the people you want to reach.${p.topics.length ? ` On the show, we talk about ${andList(p.topics)}.` : ""}`);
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

/** offset/limit: the page of the list (10 from the top unless said; the long list's "Show 10 more"). */
export async function payload(email: string, opts: { ignoreSwitch?: boolean; admin?: boolean; offset?: number; limit?: number } = {}) {
  await schemaIsReady();
  const s = await settings();
  if (!opts.ignoreSwitch && !isOn(s, email)) return { on: false };
  const profile = await storage.getProfileByEmail(email);
  // The account's main show (PM, 8 Dec: the first show by id gave Riccoh's Devil Dawg, not Warriors' Voice).
  const main = await mainShowOf(email);
  const show = main ? { title: main.title, artwork: main.artworkUrl } : undefined;
  const title = show?.title?.trim() || profile?.podcastName?.trim() || "your show";
  const st = await topicsState(email);
  const base = { on: true, show: { title, artwork: show?.artwork || "" }, transcribed: st.done.length, needed: NEEDED, audience: st.topics?.audience ?? "", lastUpdated: null as string | null };
  const left = NEEDED - st.done.length;
  if (st.done.length < NEEDED) return { ...base, state: "transcripts", message: `We find brands from what you talk about on your show. ${left === NEEDED ? "Once 3 episodes are transcribed" : `${left} more episode${left === 1 ? "" : "s"} to transcribe`}, and we'll start.`, topics: [], brands: [] };
  // Admin waits for the read (a check before customers see it); a page view reads in the background.
  if (st.stale && opts.admin) {
    try { st.topics = await buildTopics(email); } catch (e) { console.warn("Brands fit topics failed:", email, (e as Error).message); return { ...base, state: "reading", message: `Topics couldn't be read: ${(e as Error).message}`, topics: [], brands: [] }; }
  }
  else if (st.stale) await startBuild(email);
  if (st.topics && opts.admin) { st.topics = await fillAudience(email, st.topics); st.topics = await fillPhrases(email, st.topics).catch(() => st.topics); }
  const t = st.topics;
  if (t) base.audience = t.audience;
  if (!t) return { ...base, state: "reading", message: "We're reading your episodes to find your topics. This takes about a minute.", topics: [], brands: [] };
  const ep = (key: string) => ({ key, number: t.episodes[key]?.number ?? null, title: t.episodes[key]?.title ?? "" });
  const topics = t.topics.map((x) => ({ name: x.name, count: x.episodes.length, episodes: x.episodes.map(ep), quotes: x.quotes.map((q) => ({ text: q.text, number: ep(q.key).number, title: ep(q.key).title })) }));
  const terms = t.topics.slice(0, MAX_TERMS_PER_SHOW).map((x) => x.search);
  const cache = await cachedTerms(terms);
  const newTerms = terms.filter((x) => !cache.has(x));
  const adminExtra = opts.admin ? { newTerms } : {};
  const p = await pool();
  // A show whose own phrases aren't searched yet waits, and says when (PM, 3 Dec: the weekly cap can hold a show a week).
  const waiting = newTerms.length ? { ...base, ...adminExtra, lastUpdated: p.lastUpdated, state: "searching", message: await waitMessage(s), topics, brands: [] } : null;
  if (!p.brands.length) return waiting ?? { ...base, ...adminExtra, state: "searching", message: await waitMessage(s), topics, brands: [] };
  const labels = opts.admin ? await labelBrands(p.brands) : await storedLabels(p.brands.map((b) => b.id), 1);
  if (!opts.admin && (labels.size < p.brands.length || Array.from(labels.values()).some((l) => (l.v ?? 1) < LABEL_V))) await startLabel();
  const lastUpdated = p.lastUpdated;
  const scored = score(t.topics, p.brands, labels);
  if (!scored.length) return waiting ?? { ...base, ...adminExtra, lastUpdated, state: "none", message: "We didn't find brands advertising on your topics yet. We look again every week.", topics, brands: [] };
  const pitched = await getJson<Record<string, string>>(pitchedKey(email), {});
  const wide = isWide(s, email);
  const got = await picksFor(email, t, scored, new Set(Object.keys(pitched)), !!opts.admin, wide);
  if (!got.picks) return { ...base, ...adminExtra, lastUpdated, state: "reading", message: got.error ? `Brands couldn't be picked: ${got.error}` : "We're choosing the brands that fit your show best. This takes about a minute.", topics, brands: [] };
  // A saved pick can name a brand that has since left the pool or a topic the show no longer has: those are skipped.
  const byId = new Map(p.brands.map((b) => [b.id, b]));
  // A brand the podcaster has pitched stays on their list while its ads still run (PM, 4 Dec), on the topic it was
  // picked for (else its best match now). Never one that can't be shown, such as paid VA-claims help, nor one the
  // pick took out under the health rules (PM, 4 Dec: those rules come first). A brand an admin put back (undo) is
  // pinned the same way, so it shows even when the list is full: the last brand that isn't pinned makes room.
  const pinned = new Set([...Object.keys(pitched), ...got.restored].filter((id) => { const b = byId.get(id); return !!b && b.active && showable(labels.get(id)) && !got.out.includes(id); }));
  const extra: Pick[] = Array.from(pinned).filter((id) => !got.picks!.some((x) => x.id === id)).map((id) => {
    const h = got.history[id], s = scored.find((x) => x.b.id === id);
    const topic = t.topics.find((y) => y.name === h?.topic) ?? s?.named[0] ?? t.topics[0];
    return { id, topic: topic.name, why: h?.why ?? (pitched[id] ? "pitched" : "put back by an admin") };
  });
  const chosen = [...got.picks, ...extra].flatMap((x) => {
    const b = byId.get(x.id), label = labels.get(x.id), topic = t.topics.find((y) => y.name === x.topic);
    return b && label && showable(label) && topic ? [{ b, label, score: 0, fit: 0, topics: [topic], named: [topic], why: x.why }] : [];
  });
  // The kind cap again, in code, in case the answer has four of one kind. Pitched and put-back brands always stay.
  const kept = new Set(varied(chosen, wide ? WIDE.size : 10, pinned, wide ? WIDE.perKind : PER_KIND).map((x) => x.b.id));
  const top = chosen.filter((x) => kept.has(x.b.id));
  const offset = Math.max(0, opts.offset ?? 0), limit = Math.max(1, opts.limit ?? 10);
  if (!top.length) return waiting ?? { ...base, ...adminExtra, lastUpdated, state: "none", message: "We didn't find brands advertising on your topics yet. We look again every week.", topics, brands: [] };
  const facts = await factsOf(email, profile?.rssUrl ?? "");
  const brands = top.slice(offset, offset + limit).map(({ b, label, topics: ts, named, why }) => {
    const q = [...named, ...ts].flatMap((x) => x.quotes)[0];
    const quote = q ? { text: q.text, number: ep(q.key).number, title: ep(q.key).title } : null;
    return {
      id: b.id, name: b.name, fit: fitReason(named), topics: ts.map((x) => x.name), adsRunning: b.adsRunning, active: b.active,
      ad: { text: b.text, imageUrl: b.imageUrl, adLibraryUrl: b.adLibraryUrl || b.pageUrl }, pageUrl: b.pageUrl, facebookUrl: b.facebookUrl, logoUrl: b.logoUrl, website: b.website,
      quote, pitchedAt: pitched[b.id] ?? null,
      ...(opts.admin ? { offer: { kind: label.kind, sells: label.sells, for: label.for, national: label.national }, why } : {}),
      pitch: pitchFor({ brand: b.name, show: title, host: profile?.hostName ?? "", audience: t.audience, topics: named.slice(0, 2).map(topicPhrase), quote, facts }),
    };
  });
  // candidates: brands that match this show's topics and could be shown (not taken out), for the admin view.
  const admin = opts.admin ? { wide, candidates: scored.filter((x) => !got.out.includes(x.b.id)).length, takenOut: await takenOut(email, byId, labels), hidden: hiddenFor(t, p.brands, labels), pickError: got.error ?? null } : {};
  return { ...base, ...adminExtra, ...admin, lastUpdated, state: "ready", message: "", topics, brands, total: top.length, offset, limit, more: offset + limit < top.length };
}

/** Admin only: brands that match this show's topics but a label flag hides, best fit first, to check the flags. */
function hiddenFor(t: Topics, brands: BrandAd[], labels: Map<string, Label>) {
  return score(t.topics, brands, labels, { hidden: true }).slice(0, 30).map((x) => ({
    id: x.b.id, name: x.b.name, by: hiddenBy(x.label), kind: x.label.kind, sells: x.label.sells, topic: x.named[0]?.name ?? "",
    ad: x.b.text.slice(0, 400), adLibraryUrl: x.b.adLibraryUrl || x.b.pageUrl,
  }));
}

/** Admin only: brands taken out of this show under the health or VA-claims rules, newest first, to check and undo. */
async function takenOut(email: string, byId?: Map<string, BrandAd>, labels?: Map<string, Label>) {
  const saved = await getJson<Picks | null>(pickKey(email), null);
  const removed = removedOf(saved);
  return Object.entries(removed).sort((a, b) => b[1].localeCompare(a[1])).map(([id, on]) => {
    const b = byId?.get(id), l = labels?.get(id), h = saved?.history?.[id];
    return { id, name: b?.name ?? id, sells: l?.sells ?? "", topic: h?.topic ?? "", on };
  });
}

/** Undo a wrong removal: back on the list now (on its last topic), and never taken out again on this show. No Claude call. */
async function undoTakenOut(email: string, id: string): Promise<boolean> {
  const saved = await getJson<Picks | null>(pickKey(email), null);
  if (!saved) return false;
  const removed = removedOf(saved);
  if (!removed[id]) return false;
  delete removed[id];
  const restored = Array.from(new Set([...(saved.restored ?? []), id]));
  const h = saved.history?.[id];
  // On a full list it takes the place of the last brand the podcaster hasn't pitched (the payload pins it too).
  const pitched = await getJson<Record<string, string>>(pitchedKey(email), {});
  let picks = saved.picks;
  if (h && !picks.some((x) => x.id === id)) {
    picks = [...picks];
    if (picks.length >= 10) {
      const at = picks.map((x, i) => ({ x, i })).reverse().find(({ x }) => !pitched[x.id] && !(saved.restored ?? []).includes(x.id))?.i;
      picks.splice(at ?? picks.length - 1, 1);
    }
    picks.push(h);
  }
  await setJson(pickKey(email), { ...saved, out: undefined, removed, restored, picks } satisfies Picks);
  return true;
}

// ---- Routes ---------------------------------------------------------------------------------------

export function registerBrandsFit(app: Express, requireAdmin: RequestHandler) {
  const me = (req: Parameters<typeof getSessionEmail>[0]) => (getSessionEmail(req) ?? "").trim().toLowerCase();
  const platformOnly: RequestHandler = (req, res, next) =>
    (req as { studioHost?: unknown }).studioHost || (req as { eventAdmin?: unknown }).eventAdmin ? res.status(403).json({ message: "Admins only." }) : next();
  const fail = (res: Parameters<RequestHandler>[1], e: unknown) => { console.warn("Brands fit:", (e as Error).message); res.status(500).json({ message: "Couldn't load brands just now." }); };

  const num = (v: unknown, d: number, max: number) => { const n = Math.floor(Number(v)); return v != null && v !== "" && Number.isFinite(n) && n >= 0 ? Math.min(n, max) : d; };

  app.get("/api/host/brands-fit", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try { res.json(await payload(me(req), { offset: num(req.query.offset, 0, 1000), limit: Math.max(1, num(req.query.limit, 10, 100)) })); } catch (e) { fail(res, e); }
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
    try { res.json({ ...(await payload(email, { ignoreSwitch: true, admin: true, offset: num(req.query.offset, 0, 1000), limit: Math.max(1, num(req.query.limit, WIDE.size, WIDE.size)) })), settings: await settings() }); } catch (e) { fail(res, e); }
  });

  app.get("/api/admin/brands-fit/plan", requireAdmin, platformOnly, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try { res.json(await plan(String(req.query.email ?? "").trim() || undefined)); } catch (e) { fail(res, e); }
  });

  app.post("/api/admin/brands-fit/run", requireAdmin, platformOnly, async (req, res) => {
    if (req.body?.go !== true) return res.status(400).json({ message: "Check GET /api/admin/brands-fit/plan first, then send { go: true }." });
    const terms = Array.isArray(req.body?.terms) ? (req.body.terms as unknown[]).map((x) => String(x)).slice(0, 40) : undefined;
    // oneOff: this run's own limit instead of the weekly cap (1 to 60; the floor still stops it). page2: needs terms.
    const oneOff = req.body?.oneOff == null ? undefined : Math.max(1, Math.min(60, Math.round(Number(req.body.oneOff)) || 0));
    const page2 = req.body?.page2 === true;
    if (page2 && !terms?.length && !String(req.body?.email ?? "").trim()) return res.status(400).json({ message: "A second page needs an account (email) or the phrases (terms)." });
    try { res.json(await run({ only: String(req.body?.email ?? "").trim() || undefined, search: true, terms, oneOff, page2 })); } catch (e) { fail(res, e); }
  });

  /** Read only, no Claude, no search: every account the run covers, with where its topics and pick stand. */
  app.get("/api/admin/brands-fit/shows", requireAdmin, platformOnly, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const s = await settings();
      const emails = s.launch === "off" ? await runAccounts({ ...s, launch: "all" }) : await runAccounts(s);
      const shows = [];
      for (const email of emails) {
        const t = await getJson<Topics | null>(topicsKey(email), null);
        const pk = await getJson<Picks | null>(pickKey(email), null);
        shows.push({
          email, topics: t?.topics?.length ?? 0, topicsAt: t?.at ?? null,
          picks: pk?.picks?.length ?? 0, pickedAt: pk?.at ?? null, takenOut: Object.keys(removedOf(pk)).length,
        });
      }
      res.json({ shows });
    } catch (e) { fail(res, e); }
  });

  /** Correct a label flag: { id, claims?: false, leadgen?: false } sets it, { id, clear: true } removes the correction. */
  app.post("/api/admin/brands-fit/label", requireAdmin, platformOnly, async (req, res) => {
    const id = String(req.body?.id ?? "").trim().slice(0, 80);
    if (!/^(fb:\d+|name:[a-z0-9-]+)$/.test(id)) return res.status(400).json({ message: "Which brand?" });
    try {
      const o = await getJson<Record<string, Override>>(OVERRIDES, {});
      if (req.body?.clear === true) delete o[id];
      else {
        if (req.body?.claims !== false && req.body?.leadgen !== false) return res.status(400).json({ message: "Send claims: false or leadgen: false." });
        o[id] = { ...(o[id] ?? {}), ...(req.body?.claims === false ? { claims: false as const } : {}), ...(req.body?.leadgen === false ? { leadgen: false as const } : {}), at: now() };
      }
      await setJson(OVERRIDES, o);
      res.json({ id, override: o[id] ?? null });
    } catch (e) { fail(res, e); }
  });

  /** Undo a wrong removal: { email, id }. Returns the show's taken-out list after the undo. */
  app.post("/api/admin/brands-fit/taken-out/undo", requireAdmin, platformOnly, async (req, res) => {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const id = String(req.body?.id ?? "").trim().slice(0, 80);
    if (!email || !id) return res.status(400).json({ message: "Which account and brand?" });
    try {
      if (!(await undoTakenOut(email, id))) return res.status(404).json({ message: "That brand isn't taken out of this show." });
      const p = await pool();
      res.json({ id, takenOut: await takenOut(email, new Map(p.brands.map((b) => [b.id, b])), await storedLabels(p.brands.map((b) => b.id), 1)) });
    } catch (e) { fail(res, e); }
  });

  app.put("/api/admin/brands-fit/settings", requireAdmin, platformOnly, async (req, res) => {
    const cur = await settings();
    const b = req.body ?? {};
    const next: Settings = {
      launch: b.launch === "off" || b.launch === "list" || b.launch === "all" ? b.launch : cur.launch,
      emails: Array.isArray(b.emails) ? b.emails.map((e: unknown) => String(e).trim().toLowerCase()).filter((e: string) => /@/.test(e)).slice(0, 200) : cur.emails,
      weeklyCap: Number.isFinite(Number(b.weeklyCap)) ? Math.max(0, Math.min(200, Math.round(Number(b.weeklyCap)))) : cur.weeklyCap,
      auto: typeof b.auto === "boolean" ? b.auto : cur.auto,
      wide: Array.isArray(b.wide) ? b.wide.map((e: unknown) => String(e).trim().toLowerCase()).filter((e: string) => /@/.test(e)).slice(0, 20) : cur.wide,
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
