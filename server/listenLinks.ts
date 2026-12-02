// Apple Podcasts and Spotify for directory cards that have neither from a hosted show nor their own profile
// (Andrew via PM, 2 Dec: the logos on every card whose creator HAS Apple or Spotify).
//
// Run by hand from admin, never on a page view. Apple comes from Apple's free iTunes Search: the show's feed must
// match a listing's feedUrl exactly (searched by the show's title, then by the host's name). Two listings on one
// feed: the one with the newest episode, if that's clear. No feed: an exact title with the host's name, one listing
// only. Spotify comes from Podchaser (one title search per card): only a show whose feed or Apple id matches exactly.
//
// POST /api/admin/directory/listen-links?dry=1 proposes and writes nothing. Writing takes the proposal back in the
// body ({ apply: [...] }), so what's written is exactly what was checked. Each card's answer is kept in site_settings
// "listen:<profileId>" with the feed it was found for; the cards (directories.ts listenLinks) read it.
import type { Express, RequestHandler } from "express";
import { storage } from "./storage.js";
import { keptOutOfDirectories } from "../shared/review.js";
import { pathOf } from "../shared/schema.js";
import { listenLinks, LISTEN_PREFIX, normFeed } from "./directories.js";
import { podchaserOn, podchaserSearchRaw } from "./podchaser.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const normText = (s: unknown) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const appleOf = (id: string) => `https://podcasts.apple.com/podcast/id${id}`;
const APPLE_OK = /^https:\/\/podcasts\.apple\.com\/[^\s"'<>,]+$/;
const SPOTIFY_OK = /^https:\/\/open\.spotify\.com\/show\/[A-Za-z0-9]{10,40}$/;

type ItunesShow = { collectionId: number; collectionName?: string; artistName?: string; feedUrl?: string; releaseDate?: string };
/** Apple asks for about 20 a minute: a gap between calls. */
let lastItunes = 0;
async function itunes(term: string): Promise<ItunesShow[]> {
  const wait = lastItunes + 3100 - Date.now();
  if (wait > 0) await sleep(wait);
  lastItunes = Date.now();
  const r = await fetch(`https://itunes.apple.com/search?media=podcast&entity=podcast&limit=50&term=${encodeURIComponent(term)}`, { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`iTunes ${r.status}`);
  return (((await r.json()) as { results?: ItunesShow[] }).results ?? []).filter((x) => x && x.collectionId);
}

export type Proposal = {
  profileId: number; host: string; show: string; feed: string;
  before: { appleUrl: string; spotifyUrl: string };
  appleUrl: string; appleHow: string; spotifyUrl: string; spotifyHow: string; notes: string[];
};

/** Newest episode wins among listings on one feed; a tie (or no dates) is no answer. */
function newest(xs: ItunesShow[]): ItunesShow | null {
  if (xs.length === 1) return xs[0];
  const dated = xs.map((x) => ({ x, t: Date.parse(x.releaseDate ?? "") || 0 })).sort((a, b) => b.t - a.t);
  return dated.length > 1 && dated[0].t > dated[1].t ? dated[0].x : null;
}

async function propose(p: { id: number; email: string; hostName: string; podcastName: string; rssUrl: string; socialLinks: string }, have: { appleUrl: string; spotifyUrl: string }): Promise<Proposal> {
  const feed = (p.rssUrl || "").trim(), title = p.podcastName.trim(), host = p.hostName.trim();
  const out: Proposal = { profileId: p.id, host, show: title, feed, before: { ...have }, appleUrl: have.appleUrl, appleHow: have.appleUrl ? "already" : "", spotifyUrl: have.spotifyUrl, spotifyHow: have.spotifyUrl ? "already" : "", notes: [] };
  let appleId = (have.appleUrl.match(/\/id(\d+)/) ?? [])[1] ?? "";
  if (!title) { out.notes.push("no show title"); return out; }
  if (!appleId) {
    try {
      const seen = new Map<number, ItunesShow>();
      const add = (xs: ItunesShow[]) => xs.forEach((x) => seen.set(x.collectionId, x));
      const onFeed = () => Array.from(seen.values()).filter((x) => normFeed(x.feedUrl ?? "") === normFeed(feed));
      add(await itunes(title));
      if (feed) {
        if (!onFeed().length && host) add(await itunes(host));
        const m = onFeed();
        const pick = newest(m);
        if (pick) { appleId = String(pick.collectionId); out.appleHow = m.length > 1 ? "feed, newest of " + m.length : "feed"; }
        else out.notes.push(m.length ? `${m.length} Apple listings on this feed, no clear newest` : "feed not found on Apple");
      } else {
        if (host) add(await itunes(host));
        const t = normText(title), h = normText(host);
        const m = Array.from(seen.values()).filter((x) => normText(x.collectionName) === t && !!h && normText(x.artistName).includes(h));
        if (m.length === 1) { appleId = String(m[0].collectionId); out.appleHow = "title + host"; }
        else out.notes.push(`no feed; ${m.length} exact title + host listings`);
      }
      if (appleId && !out.appleUrl) out.appleUrl = appleOf(appleId);
    } catch (e) { out.notes.push(`Apple: ${(e as Error).message}`); }
  }
  if (!out.spotifyUrl && (feed || appleId) && podchaserOn()) {
    try {
      const list = await podchaserSearchRaw(title);
      const byFeed = feed ? list.filter((s) => normFeed(String(s?.rssUrl ?? "")) === normFeed(feed)) : [];
      const byApple = appleId ? list.filter((s) => String(s?.applePodcastsId ?? "") === appleId) : [];
      const ids = Array.from(new Set([...byFeed, ...byApple].map((s) => String(s?.spotifyId ?? "")).filter(Boolean)));
      if (ids.length === 1) { out.spotifyUrl = `https://open.spotify.com/show/${ids[0]}`; out.spotifyHow = byFeed.some((s) => String(s?.spotifyId ?? "") === ids[0]) ? "Podchaser feed" : "Podchaser Apple id"; }
      else out.notes.push(ids.length ? `${ids.length} Spotify ids on exact matches` : `Podchaser: ${byFeed.length + byApple.length} exact matches, no Spotify id`);
    } catch (e) { out.notes.push(`Podchaser: ${(e as Error).message}`); }
  }
  return out;
}

/** The cards: everyone the Member Directory or a public directory can show (directories.ts's own filters). */
async function cardProfiles() {
  return (await storage.listAllProfiles())
    .filter((p) => p.hostName.trim() && (p.directoryImage || p.photoUrl || "").trim() && !p.directoryHidden && !keptOutOfDirectories(p.email) && pathOf(p.interests) !== "brand")
    .sort((a, b) => a.id - b.id);
}

export function registerListenLinks(app: Express, requireAdmin: RequestHandler) {
  /**
   * ?dry=1&from=<profileId>&limit=<n>: proposals for cards from that id on (12 a call by default, so a call stays
   * well inside the function's time), and `next` for the call after. Nothing is written.
   * Body { apply: Proposal[] } (no dry): keeps each card's links, checked again here, and writes nothing else.
   */
  app.post("/api/admin/directory/listen-links", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if ((req as { studioHost?: unknown }).studioHost) return res.status(403).json({ message: "Admins only." });
    const cards = await cardProfiles();
    if (req.query.dry !== "1") {
      const apply = Array.isArray(req.body?.apply) ? (req.body.apply as Partial<Proposal>[]).slice(0, 500) : null;
      if (!apply) return res.status(400).json({ message: "Run with ?dry=1 first, then send its proposals back as { apply }." });
      const byId = new Map(cards.map((p) => [p.id, p]));
      let kept = 0, skipped = 0;
      for (const a of apply) {
        const p = byId.get(Number(a.profileId));
        const appleUrl = typeof a.appleUrl === "string" && APPLE_OK.test(a.appleUrl) ? a.appleUrl : "";
        const spotifyUrl = typeof a.spotifyUrl === "string" && SPOTIFY_OK.test(a.spotifyUrl) ? a.spotifyUrl : "";
        // Only what this run found ("already" came from the show or profile, which keep their own).
        const newApple = a.appleHow && a.appleHow !== "already" ? appleUrl : "";
        const newSpotify = a.spotifyHow && a.spotifyHow !== "already" ? spotifyUrl : "";
        if (!p || (!newApple && !newSpotify)) { skipped++; continue; }
        // A link kept earlier for this same feed stays unless this run found a new one.
        let old: { appleUrl?: string; spotifyUrl?: string; feed?: string } = {};
        try { old = JSON.parse((await storage.getSetting(`${LISTEN_PREFIX}${p.id}`)) || "{}") ?? {}; } catch { /* none */ }
        const sameFeed = old.feed === normFeed(p.rssUrl || "");
        await storage.setSetting(`${LISTEN_PREFIX}${p.id}`, JSON.stringify({
          appleUrl: newApple || (sameFeed ? old.appleUrl ?? "" : ""), spotifyUrl: newSpotify || (sameFeed ? old.spotifyUrl ?? "" : ""),
          feed: normFeed(p.rssUrl || ""), at: new Date().toISOString(),
        }));
        kept++;
      }
      return res.json({ kept, skipped });
    }
    const from = Number(req.query.from) || 0;
    const limit = Math.min(30, Math.max(1, Number(req.query.limit) || 12));
    const listen = await listenLinks();
    const todo = cards.filter((p) => p.id >= from);
    const batch = todo.slice(0, limit);
    const rows: Proposal[] = [];
    for (const p of batch) {
      const have = listen(p);
      rows.push(have.appleUrl && have.spotifyUrl
        ? { profileId: p.id, host: p.hostName.trim(), show: p.podcastName.trim(), feed: p.rssUrl, before: have, appleUrl: have.appleUrl, appleHow: "already", spotifyUrl: have.spotifyUrl, spotifyHow: "already", notes: [] }
        : await propose(p, have));
    }
    res.json({ cards: cards.length, from, next: todo[limit]?.id ?? null, rows });
  });
}
