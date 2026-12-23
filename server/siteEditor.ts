// The podcast website's editor and its settings (21 Dec 2026, Andrew via PM: "Podcast Website, a free site for every MV
// podcaster"). Contract and types: shared/siteConfig.ts. The public site itself is server/site.ts, which calls into here
// (this file never imports site.ts, so there is no import cycle; site.ts hands it what it needs).
//
// - One settings row per SmartLink page (site_configs), written only when a host changes something. No row = the Classic
//   site as it always was, published. The draft starts as a pre-fill computed from their show when they first open the
//   editor; nothing is written for it.
// - Visitors see only `published`. The editor edits `draft`. The private preview of the draft is the real site with
//   ?preview=<token>: the token is made from the server secret and the page, so it needs no row and no write.
// - site-editor:mode off (default) | admin | only | everyone, same as newsletter:mode; while it is off the editor routes 404.
// - Removing "Powered by Military Voices" and a custom address are paid (Scale and Pro). Refused here, not just hidden.
import type { Express, Request, RequestHandler } from "express";
import crypto from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { db, storage, schemaIsReady } from "./storage.js";
import { getAdminEmail } from "./session.js";
import { brandFromArt } from "./siteColors.js";
import { readableBrand } from "../shared/siteLook.js";
import { FEED_ORIGIN, SITE_ORIGIN } from "./origins.js";
import { bioEvents, bioPages, bioSubscribers, hostedShows, listenerQuestions, podcasterProfiles, siteConfigs, siteVersions, type BioPageRow } from "../shared/schema.js";
import { parseBrands } from "../shared/bio.js";
import { SERVER_OWNED_DIRECTORIES } from "./hostDirectories.js";
import { VERSIONS_KEPT, VERSION_LINES, summarizeChange, type SiteVersionItem, type VersionBy } from "../shared/siteVersions.js";
import { SITE_TEMPLATES, DEFAULT_SITE, cleanSite, isSiteTemplate, cleanListenUrl, type ListenLink, type SiteConfig, type SiteDraftSaved, type SiteEditorState, type SiteLook } from "../shared/siteConfig.js";

const ORIGIN = SITE_ORIGIN;
export const SITE_WRITE_MODEL = "claude-sonnet-5-5";
const MODE_KEY = "site-editor:mode";
const ONLY_KEY = "site-editor:only";
const WRITES_PER_DAY = 5;
const now = () => new Date().toISOString();
const day = () => now().slice(0, 10);

/** What this file needs to know of a show (site.ts's Show has more). */
export type ShowLite = { title: string; description: string; artworkUrl: string; appleUrl: string; spotifyUrl: string; feedUrl: string; episodes: { title: string }[] };
export type SiteDeps = {
  showFor: (row: BioPageRow) => Promise<ShowLite | null>;
  /** The page behind a handle when it is published and its site is on (what visitors can reach). */
  pageFor: (handle: string) => Promise<BioPageRow | null>;
};

// ---- who may use the editor ----
type Mode = "off" | "admin" | "only" | "everyone";
async function mode(): Promise<Mode> {
  const v = await storage.getSetting(MODE_KEY).catch(() => null);
  return v === "admin" || v === "only" || v === "everyone" ? v : "off";
}
async function onlyThese(): Promise<{ account: string; email: string }[]> {
  try { const v = JSON.parse((await storage.getSetting(ONLY_KEY)) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
async function allowed(req: Request): Promise<boolean> {
  const m = await mode();
  const who = String((req as any).hostEmail ?? "").trim().toLowerCase();
  if (m === "only") return !!who && (await onlyThese()).some((a) => a.email === who);
  return m === "everyone" || (m === "admin" && !!getAdminEmail(req));
}

// ---- plan ----
type PlanName = "growth" | "creator" | "pro";
/** Growth until there is a paid plan in good standing (comped plans are ordinary active rows). */
export async function planNameOf(email: string): Promise<PlanName> {
  const sub = await storage.getSubscription(email).catch(() => undefined);
  if (sub && ["active", "trialing", "past_due"].includes(sub.status) && (sub.plan === "pro" || sub.plan === "creator")) return sub.plan;
  return "growth";
}
const UPGRADE = "Removing “Powered by Military Voices” and using your own web address come with Scale and Pro.";

// ---- reading and writing the settings ----
const parse = (s: string | undefined | null): SiteConfig | null => {
  if (!s) return null;
  try { return cleanSite(JSON.parse(s), DEFAULT_SITE); } catch { return null; }
};
const canon = (c: SiteConfig) => JSON.stringify(c);
async function rowOf(pageId: number) {
  await schemaIsReady();
  const [r] = await db.select().from(siteConfigs).where(eq(siteConfigs.pageId, pageId)).limit(1);
  return r;
}
async function pageOfHost(hostEmail: string): Promise<BioPageRow | undefined> {
  await schemaIsReady();
  const [r] = await db.select().from(bioPages).where(eq(bioPages.email, hostEmail)).limit(1);
  return r;
}

// ---- version history (22 Dec 2026) ----
/** The day a version was made, for "Restored the version from Dec 22". UTC, since a host's own zone is not known here. */
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export type SaveOpts = {
  /** The line to store. Default: what changed since `against`. */
  summary?: string;
  /** What to compare with for the default line: null = nothing before it. Default: the newest saved version. */
  against?: SiteConfig | null;
  /** Saved just before a change. Not saved again when the newest version already holds exactly these settings. */
  snapshot?: boolean;
  /** A restore always makes a new version, even when the settings match one already saved. */
  force?: boolean;
};
/**
 * Save one version of a site's settings, then keep only the newest VERSIONS_KEPT. Returns the version's id (the newest one
 * when nothing new needed saving). Never throws into the caller's request: a failed save is logged and the host's real
 * action goes ahead, since the history is a safety net, not the thing they asked for.
 */
export async function saveVersion(pageId: number, config: SiteConfig, by: VersionBy, opts: SaveOpts = {}): Promise<number | null> {
  try {
    await schemaIsReady();
    const body = canon(config);
    const [last] = await db.select().from(siteVersions).where(eq(siteVersions.pageId, pageId)).orderBy(desc(siteVersions.id)).limit(1);
    if (!opts.force && last && last.config === body && (opts.snapshot || last.madeBy === by)) return last.id;
    const against = opts.against !== undefined ? opts.against : last ? parse(last.config) : null;
    const [made] = await db.insert(siteVersions).values({ pageId, createdAt: now(), madeBy: by, summary: opts.summary ?? summarizeChange(against, config), config: body }).returning({ id: siteVersions.id });
    // The newest VERSIONS_KEPT stay: everything older than the 30th newest goes.
    const [edge] = await db.select({ id: siteVersions.id }).from(siteVersions).where(eq(siteVersions.pageId, pageId)).orderBy(desc(siteVersions.id)).limit(1).offset(VERSIONS_KEPT - 1);
    if (edge) await db.delete(siteVersions).where(and(eq(siteVersions.pageId, pageId), lt(siteVersions.id, edge.id)));
    return made.id;
  } catch (e) {
    console.warn("Site version not saved:", (e as Error).message);
    return null;
  }
}
/** One saved version of this page, or nothing (another page's version is nothing too). */
async function versionOf(pageId: number, id: number) {
  if (!Number.isInteger(id) || id < 1) return undefined;
  await schemaIsReady();
  const [v] = await db.select().from(siteVersions).where(and(eq(siteVersions.id, id), eq(siteVersions.pageId, pageId))).limit(1);
  return v;
}

// ---- the pre-filled draft ----
const DIR_NAMES: Record<string, string> = {
  apple: "Apple Podcasts", spotify: "Spotify", amazon: "Amazon Music", iheart: "iHeartRadio", youtube: "YouTube", youtubemusic: "YouTube Music",
  podchaser: "Podchaser", listennotes: "Listen Notes", pocketcasts: "Pocket Casts", castbox: "Castbox", deezer: "Deezer", overcast: "Overcast", tunein: "TuneIn",
};
/** The links the show already has: Apple, Spotify and the other Directory listings that are live, then the feed. */
export async function directoryLinksFor(row: BioPageRow, show: ShowLite | null): Promise<ListenLink[]> {
  const out: ListenLink[] = [];
  const add = (id: string, label: string, url: string) => {
    const u = cleanListenUrl(String(url || ""));
    if (u && !out.some((l) => l.url === u || l.id === id)) out.push({ id, label, url: u });
  };
  let dirs: Record<string, { state?: string; url?: string }> = {};
  if (show?.feedUrl) {
    const shows = await db.select().from(hostedShows).where(eq(hostedShows.email, row.email)).catch(() => []);
    const mine = shows.find((s) => `${FEED_ORIGIN}/feed/${s.slug}` === show.feedUrl);
    if (mine) { try { dirs = JSON.parse(mine.directories || "{}") ?? {}; } catch { dirs = {}; } }
  }
  const live = (k: string) => (dirs[k]?.state === "live" || dirs[k]?.state === undefined ? dirs[k]?.url || "" : "");
  add("apple", DIR_NAMES.apple, live("apple") || show?.appleUrl || "");
  add("spotify", DIR_NAMES.spotify, live("spotify") || show?.spotifyUrl || "");
  for (const k of Object.keys(dirs)) if (k !== "apple" && k !== "spotify") add(`dir-${k.replace(/[^a-z0-9]/gi, "").slice(0, 14)}`, DIR_NAMES[k] ?? k.charAt(0).toUpperCase() + k.slice(1), live(k));
  add("rss", "RSS feed", show?.feedUrl ?? "");
  return out;
}

/** The settings a host starts from: the show's name, words, cover and links, with colors taken from the cover. */
export async function prefillFor(row: BioPageRow, show: ShowLite | null): Promise<SiteConfig> {
  const brand = show?.artworkUrl ? await brandFromArt(show.artworkUrl) : null;
  return cleanSite({
    template: 1,
    showName: show?.title || row.displayName || row.handle,
    about: show?.description || row.bio || "",
    colors: brand ?? DEFAULT_SITE.colors,
    listen: await directoryLinksFor(row, show),
    sections: { latest: true, guests: true, newsletter: false, sponsors: parseBrands(row.brands).on },
  }, DEFAULT_SITE);
}

// ---- the private preview ----
function previewToken(row: { id: number }, rotation = ""): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) return "";
  return crypto.createHmac("sha256", secret).update(`site-preview:${row.id}:${rotation}`).digest("hex").slice(0, 32);
}
/** Is `token` this page's preview key? (An empty secret never matches.) */
export async function previewOk(row: { id: number }, token: string): Promise<boolean> {
  const t = String(token || "");
  if (t.length !== 32) return false;
  const cfg = await rowOf(row.id).catch(() => undefined);
  const want = previewToken(row, cfg?.draftToken ?? "");
  return !!want && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(want));
}

// ---- what the public site draws ----
export interface LookOpts { preview?: boolean; template?: number; /** A saved version of this page to draw (private preview only). */ version?: number }
/** The `site` part of the public site's answer: published settings for visitors, the draft for a private preview. */
export async function siteLookFor(row: BioPageRow, show: ShowLite | null, opts: LookOpts = {}): Promise<SiteLook> {
  const cfg = await rowOf(row.id).catch(() => undefined);
  const paid = (await planNameOf(row.email)) !== "growth";
  let base: SiteConfig | null;
  let legacy = false;
  let previewNote = "";
  if (opts.preview) {
    const was = opts.version ? await versionOf(row.id, opts.version).catch(() => undefined) : undefined;
    const wasConfig = was ? parse(was.config) : null;
    base = wasConfig ?? parse(cfg?.draft) ?? (await prefillFor(row, show));
    if (wasConfig && was) previewNote = `Preview of the version from ${dayOf(was.createdAt)}. Nothing is changed until you restore it.`;
    if (isSiteTemplate(opts.template)) base = { ...base, template: opts.template };
  } else {
    base = parse(cfg?.published);
    if (!base) { base = { ...DEFAULT_SITE, showName: show?.title || row.displayName }; legacy = true; }
  }
  return { ...base, poweredBy: paid ? base.poweredBy : true, preview: !!opts.preview, previewNote, legacy, subscribeUrl: base.sections.newsletter ? `/api/public/site/${row.handle}/subscribe` : "" };
}

// ---- "Write it for me" ----
type Ask = (q: { system: string; prompt: string }) => Promise<string>;
const askClaude: Ask = async (q) => {
  const out = await new Anthropic().messages.create({
    model: SITE_WRITE_MODEL, max_tokens: 700, system: q.system,
    output_config: { effort: "low", format: { type: "json_schema", schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"], additionalProperties: false } } },
    messages: [{ role: "user", content: q.prompt }],
  });
  if (out.stop_reason !== "end_turn") throw new Error(`stopped: ${out.stop_reason}`);
  return String(JSON.parse(out.content.map((c) => (c.type === "text" ? c.text : "")).join("")).text ?? "");
};
let ask: Ask = askClaude;
/** Tests only: a stand-in for Claude, so nothing is spent. */
export const useAsk = (a: Ask | null) => { ask = a ?? askClaude; };
export const ABOUT_SYSTEM = [
  "You write the About text for a podcast's website.",
  "Plain text only: no markdown, no headings, no bullet lists, no emoji.",
  "Short, clear sentences a thirteen-year-old can read (eighth grade). Two to four short paragraphs, under 900 characters in all.",
  "Use only facts that are in the material you are given. Never invent guests, awards, numbers, places, dates or claims. If the material is thin, write less.",
  "Write about the show in the third person (\"The show...\"). Do not write as \"I\" or \"we\".",
].join(" ");
/** Their words, tidied: markdown marks out, blank lines between paragraphs, cut to the About limit. */
export const tidyAbout = (t: string) => t.replace(/\r\n?/g, "\n").replace(/[*_#`>]+/g, "").replace(/^\s*[-•]\s+/gm, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1500);
const writeKey = (pageId: number) => `site-write:${pageId}:${day()}`;
const writesToday = async (pageId: number) => Number((await storage.getSetting(writeKey(pageId)).catch(() => "")) || 0) || 0;

// ---- routes ----
const recent = new Map<string, number[]>();
export function registerSiteEditor(app: Express, requireHostSession: RequestHandler, requireAdmin: RequestHandler, deps: SiteDeps): void {
  const hostEmail = (req: Request) => String((req as any).hostEmail ?? "").trim().toLowerCase();
  /** Their page, or the plain answer to send instead. */
  async function mine(req: Request, res: import("express").Response): Promise<BioPageRow | null> {
    if (!(await allowed(req))) { res.status(404).json({ message: "Not open to your account yet." }); return null; }
    const row = await pageOfHost(hostEmail(req));
    if (!row) { res.status(404).json({ message: "Set up your Social Bio Link first." }); return null; }
    return row;
  }
  const urlOf = (row: BioPageRow) => `${ORIGIN}/${row.handle}/show`;
  const saved = (draft: SiteConfig, published: SiteConfig | null): SiteDraftSaved => ({ draft, dirty: !published || canon(draft) !== canon(published), prefilled: false });

  app.get("/api/host/site/editor", requireHostSession, async (req, res) => {
    const row = await mine(req, res);
    if (!row) return;
    res.setHeader("Cache-Control", "no-store");
    const [cfg, show, plan] = await Promise.all([rowOf(row.id), deps.showFor(row).catch(() => null), planNameOf(row.email)]);
    const published = parse(cfg?.published);
    const stored = parse(cfg?.draft);
    const draft = stored ?? (await prefillFor(row, show));
    const token = previewToken(row, cfg?.draftToken ?? "");
    const paid = plan !== "growth";
    const out: SiteEditorState = {
      handle: row.handle, url: urlOf(row),
      on: (await storage.getSetting(`site-off:${row.id}`)) !== "1",
      everPublished: !!published, publishedAt: cfg?.publishedAt ?? "",
      published, draft, dirty: !published || canon(draft) !== canon(published), prefilled: !stored,
      templates: SITE_TEMPLATES,
      previewUrl: token ? `${urlOf(row)}?preview=${token}` : "",
      previewUrlFor: token ? `${urlOf(row)}?preview=${token}&template=` : "",
      plan: { key: plan, canRemovePoweredBy: paid, canCustomDomain: paid, upgradeLine: UPGRADE },
      show: show ? { title: show.title, description: show.description, artworkUrl: show.artworkUrl } : null,
      fallbackHeroUrl: row.heroUrl || show?.artworkUrl || "",
      directoryLinks: await directoryLinksFor(row, show),
      writesLeft: Math.max(0, WRITES_PER_DAY - (await writesToday(row.id))),
    };
    res.json(out);
  });

  /**
   * "From your cover art" (22 Dec 2026): four colors read from the host's own show cover, made to read on every look. The only picture
   * ever fetched is that cover (the address comes from their show, never from the request), by the same guarded fetch as the pre-fill,
   * and the answer is remembered per cover address. Nothing is saved: the editor shows them and the host applies them.
   *   { ok: true, colors: { accent, ink, sand, paper } }   // #rrggbb; ink is the text color
   *   { ok: false, reason: "no-cover" | "no-color" }       // no picture yet, or black and white art / unreadable
   */
  app.get("/api/host/site/cover-colors", requireHostSession, async (req, res) => {
    const row = await mine(req, res);
    if (!row) return;
    res.setHeader("Cache-Control", "private, no-store");
    const show = await deps.showFor(row).catch(() => null);
    const cover = String(show?.artworkUrl ?? "").trim();
    if (!cover) return res.json({ ok: false, reason: "no-cover" });
    const brand = await brandFromArt(cover);
    if (!brand) return res.json({ ok: false, reason: "no-color" });
    res.json({ ok: true, colors: readableBrand(brand) });
  });

  /** Any fields of the settings; only those sent change. Saves as they go. */
  app.put("/api/host/site/draft", requireHostSession, async (req, res) => {
    const row = await mine(req, res);
    if (!row) return;
    const paid = (await planNameOf(row.email)) !== "growth";
    if (req.body?.poweredBy === false && !paid) return res.status(402).json({ message: UPGRADE, upgrade: true });
    const [cfg, show] = await Promise.all([rowOf(row.id), deps.showFor(row).catch(() => null)]);
    const cur = parse(cfg?.draft) ?? (await prefillFor(row, show));
    const next = cleanSite(req.body, cur);
    if (!paid) next.poweredBy = true;
    // A new look is the one change that rewrites the whole page, so what the draft holds now is saved first and can be gone back to.
    if (next.template !== cur.template) await saveVersion(row.id, cur, "template", { snapshot: true, summary: VERSION_LINES.beforeLook(SITE_TEMPLATES.find((x) => x.id === next.template)?.name ?? `look ${next.template}`) });
    const t = now();
    await db.insert(siteConfigs).values({ pageId: row.id, ownerEmail: row.email, draft: canon(next), createdAt: t, updatedAt: t })
      .onConflictDoUpdate({ target: siteConfigs.pageId, set: { draft: canon(next), updatedAt: t } });
    res.json(saved(next, parse(cfg?.published)));
  });

  app.post("/api/host/site/publish", requireHostSession, async (req, res) => {
    const row = await mine(req, res);
    if (!row) return;
    const [cfg, show] = await Promise.all([rowOf(row.id), deps.showFor(row).catch(() => null)]);
    const cur = parse(cfg?.draft) ?? (await prefillFor(row, show));
    if ((await planNameOf(row.email)) === "growth") cur.poweredBy = true;
    const t = now();
    await db.insert(siteConfigs).values({ pageId: row.id, ownerEmail: row.email, draft: canon(cur), published: canon(cur), publishedAt: t, createdAt: t, updatedAt: t })
      .onConflictDoUpdate({ target: siteConfigs.pageId, set: { draft: canon(cur), published: canon(cur), publishedAt: t, updatedAt: t } });
    // Every publish is a version, described against what visitors saw before (the first publish is "The first version").
    await saveVersion(row.id, cur, "host", { against: parse(cfg?.published) });
    res.json({ publishedAt: t, url: urlOf(row), published: cur });
  });

  /** Throw away what isn't published: the draft becomes the published copy again (or the fresh pre-fill if never published). */
  app.post("/api/host/site/revert", requireHostSession, async (req, res) => {
    const row = await mine(req, res);
    if (!row) return;
    const cfg = await rowOf(row.id);
    const published = parse(cfg?.published);
    if (cfg) await db.update(siteConfigs).set({ draft: published ? canon(published) : "", updatedAt: now() }).where(eq(siteConfigs.pageId, row.id));
    const draft = published ?? (await prefillFor(row, await deps.showFor(row).catch(() => null)));
    res.json({ draft, dirty: false, prefilled: !published });
  });

  app.post("/api/host/site/write-about", requireHostSession, async (req, res) => {
    const row = await mine(req, res);
    if (!row) return;
    const used = await writesToday(row.id);
    if (used >= WRITES_PER_DAY) return res.status(429).json({ message: "That's the most we can write for you in a day. Try again tomorrow, or edit the words yourself.", writesLeft: 0 });
    const show = await deps.showFor(row).catch(() => null);
    const profile = await storage.getProfileByEmail(row.email).catch(() => undefined);
    const material = [
      `Show name: ${show?.title || row.displayName}`,
      profile?.hostName?.trim() ? `Host: ${profile.hostName.trim()}` : "",
      show?.description ? `What the show says about itself:\n${show.description.slice(0, 1500)}` : row.bio ? `The host's bio:\n${row.bio.slice(0, 800)}` : "",
      show?.episodes.length ? `Recent episode titles:\n${show.episodes.slice(0, 10).map((e) => `- ${e.title}`).join("\n")}` : "",
    ].filter(Boolean).join("\n\n");
    if (material.length < 40) return res.status(400).json({ message: "Add your show first, then we can write about it." });
    try {
      const text = tidyAbout(await ask({ system: ABOUT_SYSTEM, prompt: `${material}\n\nWrite the About text.` }));
      if (text.length < 40) throw new Error("too short");
      await storage.setSetting(writeKey(row.id), String(used + 1)); // only a good answer counts against the day
      // The host may now put this text in the About box, so what the draft holds is saved first (a version they can go back to).
      const draftNow = parse((await rowOf(row.id))?.draft) ?? (await prefillFor(row, show));
      await saveVersion(row.id, draftNow, "ai", { snapshot: true, summary: VERSION_LINES.beforeWrite });
      res.json({ text, writesLeft: Math.max(0, WRITES_PER_DAY - used - 1) });
    } catch (err) {
      console.warn("Site About write failed:", (err as Error).message);
      res.status(502).json({ message: "We couldn't write it just now. Try again in a minute." });
    }
  });

  // ---- Version History (22 Dec 2026): contract in shared/siteVersions.ts ----
  app.get("/api/host/site/versions", requireHostSession, async (req, res) => {
    const row = await mine(req, res);
    if (!row) return;
    res.setHeader("Cache-Control", "no-store");
    const [cfg, list] = await Promise.all([rowOf(row.id), db.select().from(siteVersions).where(eq(siteVersions.pageId, row.id)).orderBy(desc(siteVersions.id)).limit(VERSIONS_KEPT)]);
    const published = cfg?.published ? canon(parse(cfg.published) ?? DEFAULT_SITE) : "";
    const draft = cfg?.draft ? canon(parse(cfg.draft) ?? DEFAULT_SITE) : "";
    // "Now" marks the newest version that holds exactly those settings, so one row says "live" and one says "in your editor".
    const firstPublished = published ? list.find((v) => v.config === published)?.id : undefined;
    const firstDraft = draft ? list.find((v) => v.config === draft)?.id : undefined;
    const versions: SiteVersionItem[] = list.map((v) => ({ id: v.id, createdAt: v.createdAt, by: v.madeBy as VersionBy, summary: v.summary, isPublished: v.id === firstPublished, isDraft: v.id === firstDraft }));
    res.json({ versions, keep: VERSIONS_KEPT });
  });

  app.get("/api/host/site/versions/:id/preview", requireHostSession, async (req, res) => {
    const row = await mine(req, res);
    if (!row) return;
    res.setHeader("Cache-Control", "private, no-store");
    const v = await versionOf(row.id, Number(req.params.id));
    const config = v ? parse(v.config) : null;
    if (!v || !config) return res.status(404).json({ message: "We can't find that version." });
    const token = previewToken(row, (await rowOf(row.id))?.draftToken ?? "");
    res.json({ id: v.id, createdAt: v.createdAt, by: v.madeBy, summary: v.summary, config, previewUrl: token ? `${urlOf(row)}?preview=${token}&version=${v.id}` : "" });
  });

  /** Put a saved version back in the draft (and publish it when { publish: true }). Always saves a new version; nothing is lost. */
  app.post("/api/host/site/versions/:id/restore", requireHostSession, async (req, res) => {
    const row = await mine(req, res);
    if (!row) return;
    // Whatever goes wrong below, the person reads one plain sentence (the screen shows the message as it is).
    try {
    const v = await versionOf(row.id, Number(req.params.id));
    const config = v ? parse(v.config) : null;
    if (!v || !config) return res.status(404).json({ message: "We can't find that version." });
    const publish = req.body?.publish === true;
    const [cfg, show] = await Promise.all([rowOf(row.id), deps.showFor(row).catch(() => null)]);
    const before = parse(cfg?.draft) ?? (await prefillFor(row, show));
    const next: SiteConfig = { ...config };
    if ((await planNameOf(row.email)) === "growth") next.poweredBy = true; // the same rule as Publish
    // What they have now is kept first, unless it is already a version or is what they are going back to.
    if (canon(before) !== canon(next)) await saveVersion(row.id, before, "restore", { snapshot: true, summary: VERSION_LINES.beforeRestore });
    const newId = await saveVersion(row.id, next, "restore", { force: true, summary: VERSION_LINES.restored(dayOf(v.createdAt)) });
    if (!newId) return res.status(500).json({ message: "We couldn't save that just now. Nothing was changed. Try again in a minute." });
    const t = now();
    if (publish) {
      await db.insert(siteConfigs).values({ pageId: row.id, ownerEmail: row.email, draft: canon(next), published: canon(next), publishedAt: t, createdAt: t, updatedAt: t })
        .onConflictDoUpdate({ target: siteConfigs.pageId, set: { draft: canon(next), published: canon(next), publishedAt: t, updatedAt: t } });
    } else {
      await db.insert(siteConfigs).values({ pageId: row.id, ownerEmail: row.email, draft: canon(next), createdAt: t, updatedAt: t })
        .onConflictDoUpdate({ target: siteConfigs.pageId, set: { draft: canon(next), updatedAt: t } });
    }
    const [made] = await db.select().from(siteVersions).where(eq(siteVersions.id, newId)).limit(1);
    const restored: SiteVersionItem = { id: newId, createdAt: made?.createdAt ?? t, by: "restore", summary: made?.summary ?? "", isPublished: publish, isDraft: true };
    res.json({ restored, draft: next, published: publish, publishedAt: publish ? t : cfg?.publishedAt ?? "", url: urlOf(row) });
    } catch (e) {
      console.warn("Site version restore failed:", (e as Error)?.message);
      if (!res.headersSent) res.status(500).json({ message: "We couldn't finish that just now. Open Version History to see where things stand, then try again in a minute." });
    }
  });

  /** The signup box on a show website (template switch "newsletter"): onto the host's own Audience → Email list. */
  app.post("/api/public/site/:handle/subscribe", async (req, res) => {
    const row = await deps.pageFor(String(req.params.handle));
    if (!row) return res.status(404).json({ message: "No such site." });
    const pub = parse((await rowOf(row.id).catch(() => undefined))?.published);
    if (!pub?.sections.newsletter) return res.status(404).json({ message: "Sign-ups are off." });
    const ip = String(req.ip ?? "");
    const hits = (recent.get(ip) ?? []).filter((t) => Date.now() - t < 3600_000);
    if (hits.length >= 10) return res.status(429).json({ message: "Thanks! Try again in a little while." });
    recent.set(ip, [...hits, Date.now()]);
    if (typeof req.body?.website === "string" && req.body.website) return res.json({ ok: true }); // a bot filled the hidden field
    const address = String(req.body?.email ?? "").trim().toLowerCase().slice(0, 200);
    const name = String(req.body?.name ?? "").trim().slice(0, 80);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) return res.status(400).json({ message: "Add an email address." });
    // Someone who unsubscribed stays unsubscribed (the same list as Stay in touch): signing up again changes nothing.
    const added = await db.insert(bioSubscribers).values({ pageId: row.id, email: address, name, createdAt: now(), source: "website" }).onConflictDoNothing().returning({ id: bioSubscribers.id });
    if (added.length) {
      const token = crypto.randomBytes(18).toString("base64url");
      await db.insert(listenerQuestions).values({ pageId: row.id, email: row.email, name: name || "A listener", fromEmail: address, question: `New sign-up on your podcast website: ${name ? `${name}, ` : ""}${address}. They're on your Audience list.`, episode: "Website sign-up", token, createdAt: now() }).catch(() => {});
      await db.insert(bioEvents).values({ pageId: row.id, kind: "click", label: "Website sign-up", day: day(), createdAt: now() }).catch(() => {});
    }
    res.json({ ok: true });
  });

  // ---- admin: who the editor is open to ----
  app.get("/api/admin/site-editor", requireAdmin, async (_req, res) => {
    const m = await mode();
    res.setHeader("Cache-Control", "no-store");
    res.json({ mode: m, only: m === "only" ? (await onlyThese()).map((a) => a.account) : [] });
  });
  /** { mode }, and for "only" the accounts it's open to: { mode: "only", accounts: ["mv-<id>"] } (their social profile). */
  app.post("/api/admin/site-editor/mode", requireAdmin, async (req, res) => {
    const m = req.body?.mode;
    if (m === "only") {
      const want: string[] = Array.isArray(req.body?.accounts) ? Array.from(new Set<string>(req.body.accounts.slice(0, 20).map(String))) : [];
      const found = want.length ? await db.select({ account: podcasterProfiles.uploadPostUsername, email: podcasterProfiles.email }).from(podcasterProfiles).where(inArray(podcasterProfiles.uploadPostUsername, want)) : [];
      if (!want.length || found.length !== want.length || new Set(found.map((f) => f.account)).size !== want.length) return res.status(400).json({ message: "Name the accounts, each exactly as its social profile." });
      await storage.setSetting(ONLY_KEY, JSON.stringify(found.map((f) => ({ account: f.account, email: f.email.trim().toLowerCase() }))));
      await storage.setSetting(MODE_KEY, m);
      return res.json({ mode: m, only: want });
    }
    if (m !== "off" && m !== "admin" && m !== "everyone") return res.status(400).json({ message: "off, admin, only or everyone." });
    await storage.setSetting(MODE_KEY, m);
    res.json({ mode: m });
  });

  // ---- admin: a show's server-owned Directory entries (Listen Notes) ----
  // Same rule as the Directory admin routes: a studio-crew session may not use these.
  const adminOnly: RequestHandler = (req, res, next) => ((req as { studioHost?: unknown }).studioHost ? void res.status(403).json({ message: "Admins only." }) : next());
  /** Counts only, no addresses: how the server-owned Listen Notes entry stands across shows that aren't AI-voiced. */
  app.get("/api/admin/hosting/directory-audit", requireAdmin, adminOnly, async (_req, res) => {
    const rows = await db.select({ id: hostedShows.id, aiVoice: hostedShows.aiVoice, directories: hostedShows.directories }).from(hostedShows);
    const by: Record<string, number> = { live: 0, submitted: 0, rejected: 0, none: 0 };
    const noneWithHostListings: number[] = [];
    const submittedIds: number[] = [];
    let skipped = 0;
    for (const r of rows) {
      if (r.aiVoice) { skipped++; continue; }
      let d: Record<string, { state?: string }> = {};
      try { d = JSON.parse(r.directories || "{}") ?? {}; } catch { d = {}; }
      const st = d.listennotes?.state;
      if (st === "live" || st === "submitted" || st === "rejected") by[st]++; else { by.none++; if (Object.keys(d).length) noneWithHostListings.push(r.id); }
      if (st === "submitted") submittedIds.push(r.id);
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({ shows: rows.length, aiVoiceSkipped: skipped, listennotes: by, noneButHostSavedListings: noneWithHostListings, submitted: submittedIds });
  });
  /** Put one server-owned entry back as it was: { key: "listennotes", state: "rejected"|"submitted"|"live", url: "", at: "<ISO time>" }. Other keys stay as stored. */
  app.post("/api/admin/hosting/shows/:id/directory-entry", requireAdmin, adminOnly, async (req, res) => {
    const id = Number(req.params.id);
    const key = String(req.body?.key ?? "");
    const state = String(req.body?.state ?? "");
    const url = typeof req.body?.url === "string" ? req.body.url.trim() : "";
    const at = String(req.body?.at ?? "");
    if (!(SERVER_OWNED_DIRECTORIES as readonly string[]).includes(key)) return res.status(400).json({ message: `key must be one of: ${SERVER_OWNED_DIRECTORIES.join(", ")}.` });
    if (!["rejected", "submitted", "live"].includes(state)) return res.status(400).json({ message: "state must be rejected, submitted or live." });
    if (!Number.isFinite(Date.parse(at))) return res.status(400).json({ message: "at must be an ISO time." });
    if (url && !/^https:\/\/[^\s]+$/.test(url)) return res.status(400).json({ message: "url must be https or empty." });
    const [show] = await db.select().from(hostedShows).where(eq(hostedShows.id, id)).limit(1);
    if (!show) return res.status(404).json({ message: "No such show." });
    let d: Record<string, unknown> = {};
    try { d = JSON.parse(show.directories || "{}") ?? {}; } catch { d = {}; }
    const before = d[key] ?? null;
    d[key] = { state, url, at };
    await db.update(hostedShows).set({ directories: JSON.stringify(d), updatedAt: new Date().toISOString() }).where(eq(hostedShows.id, id));
    res.json({ ok: true, show: id, key, before, after: d[key] });
  });
}
