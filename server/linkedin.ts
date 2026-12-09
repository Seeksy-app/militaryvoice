// Connect LinkedIn in Go live (Andrew, 4 Dec 2026: "Linkedin must have the ability to add an app", like StreamYard's).
// A podcaster connects their own profile or a company Page they run. Pressing Go live in their studio then registers a
// LinkedIn Live event, adds its RTMPS address to the same egress that already goes to YouTube, posts the live video once
// LinkedIn sees the stream, and ends the event on Stop.
//
// LinkedIn's Live Events API (learn.microsoft.com/en-us/linkedin/consumer/integrations/live-video): profile and Page scopes
// can't be asked for in one sign-in, so each is its own Connect. Access tokens last 60 days and most apps get no refresh
// token, so people reconnect; we say so a week before. Tokens are sealed like YouTube's and Zoom's.
//
// Behind a switch (site setting linkedin:access), off by default: "list" lets admins and the named emails use it while
// LinkedIn reviews the app (Development tier, about 100 calls a day per API); "all" opens it once LinkedIn approves.
// Nothing here can stop a Go live: if LinkedIn fails, the rest goes out and the reason is logged without the token.
import type { Express, Request, RequestHandler } from "express";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { waitUntil } from "@vercel/functions";
import { db, storage } from "./storage.js";
import { seal, unseal } from "./secretBox.js";
import { getAdminEmail, getSessionEmail } from "./session.js";
import { CALLBACK_ORIGIN } from "./origins.js";

const clean = (v?: string) => (v ?? "").trim().replace(/^["']|["']$/g, "");
const clientId = () => clean(process.env.LINKEDIN_CLIENT_ID);
const clientSecret = () => clean(process.env.LINKEDIN_CLIENT_SECRET);
export const isLinkedinConfigured = () => !!clientId() && !!clientSecret();

const API = "https://api.linkedin.com/v2";
const OAUTH = "https://www.linkedin.com/oauth/v2";
/** The one registered on the app's Auth tab (4 Dec 2026), on militaryvoices.ai even after the site moved to .io
 *  (origins.ts). Local and preview runs keep their own. */
export const LINKEDIN_CALLBACK = `${CALLBACK_ORIGIN}/api/linkedin/callback`;
const callbackFor = (req: Request) => {
  const host = req.get("host") ?? "";
  return /militaryvoices?\.(ai|io)$/.test(host) ? LINKEDIN_CALLBACK : `${req.protocol}://${host}/api/linkedin/callback`;
};
const DAY = 86_400_000;
const now = () => new Date().toISOString();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// --- The switch ---------------------------------------------------------------------------------------------------

export type Kind = "member" | "org";
export type Access = { mode: "off" | "list" | "all"; emails: string[]; memberScopes: string; orgScopes: string };
const ACCESS = "linkedin:access";
// LinkedIn's Live page lists these. An app may be given "openid profile" in place of r_liteprofile: the Auth tab says,
// and an admin can change them here without a deploy.
const DEFAULT_SCOPES = { member: "r_liteprofile r_member_live w_member_live", org: "r_organization_admin r_organization_live w_organization_live" };

export async function getAccess(): Promise<Access> {
  let v: Partial<Access> = {};
  try { v = JSON.parse((await storage.getSetting(ACCESS)) || "{}") as Partial<Access>; } catch { /* default */ }
  return {
    mode: v.mode === "list" || v.mode === "all" ? v.mode : "off",
    emails: Array.isArray(v.emails) ? v.emails.map((e) => String(e).trim().toLowerCase()).filter((e) => e.includes("@")) : [],
    memberScopes: String(v.memberScopes || DEFAULT_SCOPES.member).trim(),
    orgScopes: String(v.orgScopes || DEFAULT_SCOPES.org).trim(),
  };
}

/** Whether this person sees Connect LinkedIn: nobody while off; admins and the named emails on "list"; everyone on "all". */
export async function canUseLinkedin(email: string, adminEmail?: string | null): Promise<boolean> {
  if (!isLinkedinConfigured() || !email) return false;
  const a = await getAccess();
  if (a.mode === "off") return false;
  if (a.mode === "all" || a.emails.includes(email.trim().toLowerCase())) return true;
  for (const e of [email, adminEmail ?? ""]) if (e && (await storage.isAdminEmail(e).catch(() => false))) return true;
  return false;
}

// --- The table ------------------------------------------------------------------------------------------------------

export type LinkedinAccount = {
  email: string; kind: Kind; urn: string; name: string; accessToken: string; expiresAt: string;
  pages: { urn: string; name: string }[]; on: boolean; liveAsset: string; livePost: string; liveAt: string;
};
const rows = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));
let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  return (ready ??= (async () => {
    // One connection per person: their profile or one Page. Connecting the other replaces it.
    await db.execute(sql`CREATE TABLE IF NOT EXISTS linkedin_accounts (
      id SERIAL PRIMARY KEY, email TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT 'member', urn TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL DEFAULT '', access_token TEXT NOT NULL DEFAULT '', expires_at TEXT NOT NULL DEFAULT '',
      pages TEXT NOT NULL DEFAULT '[]', use_live INTEGER NOT NULL DEFAULT 1, live_asset TEXT NOT NULL DEFAULT '',
      live_post TEXT NOT NULL DEFAULT '', live_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`);
  })().catch((e) => { ready = null; throw e; }));
}
const toAccount = (r: Record<string, unknown>): LinkedinAccount => {
  let pages: LinkedinAccount["pages"] = [];
  try { pages = JSON.parse(String(r.pages || "[]")); } catch { /* none */ }
  return {
    email: String(r.email), kind: r.kind === "org" ? "org" : "member", urn: String(r.urn ?? ""), name: String(r.name ?? ""),
    accessToken: unseal(String(r.access_token ?? "")), expiresAt: String(r.expires_at ?? ""), pages,
    on: Number(r.use_live ?? 1) === 1, liveAsset: String(r.live_asset ?? ""), livePost: String(r.live_post ?? ""), liveAt: String(r.live_at ?? ""),
  };
};
const keyOf = (email: string) => email.trim().toLowerCase();

export async function getLinkedin(email: string): Promise<LinkedinAccount | null> {
  if (!email) return null;
  await ensure();
  const [r] = rows(await db.execute(sql`SELECT * FROM linkedin_accounts WHERE email = ${keyOf(email)}`));
  return r ? toAccount(r) : null;
}
export async function listLinkedin(): Promise<LinkedinAccount[]> {
  await ensure();
  return rows(await db.execute(sql`SELECT * FROM linkedin_accounts ORDER BY id`)).map(toAccount);
}
async function saveConnection(email: string, v: { kind: Kind; urn: string; name: string; accessToken: string; expiresAt: string; pages: LinkedinAccount["pages"] }) {
  await ensure();
  const tok = seal(v.accessToken), pages = JSON.stringify(v.pages);
  await db.execute(sql`INSERT INTO linkedin_accounts (email, kind, urn, name, access_token, expires_at, pages, use_live, created_at)
    VALUES (${keyOf(email)}, ${v.kind}, ${v.urn}, ${v.name}, ${tok}, ${v.expiresAt}, ${pages}, 1, ${now()})
    ON CONFLICT (email) DO UPDATE SET kind = ${v.kind}, urn = ${v.urn}, name = ${v.name}, access_token = ${tok},
      expires_at = ${v.expiresAt}, pages = ${pages}, use_live = 1, live_asset = '', live_post = '', live_at = ''`);
}
async function setFields(email: string, f: { urn?: string; name?: string; on?: boolean; liveAsset?: string; livePost?: string; liveAt?: string }) {
  await ensure();
  const k = keyOf(email);
  if (f.urn !== undefined) await db.execute(sql`UPDATE linkedin_accounts SET urn = ${f.urn}, name = ${f.name ?? ""} WHERE email = ${k}`);
  if (f.on !== undefined) await db.execute(sql`UPDATE linkedin_accounts SET use_live = ${f.on ? 1 : 0} WHERE email = ${k}`);
  if (f.liveAsset !== undefined) await db.execute(sql`UPDATE linkedin_accounts SET live_asset = ${f.liveAsset}, live_at = ${f.liveAt ?? ""} WHERE email = ${k}`);
  if (f.livePost !== undefined) await db.execute(sql`UPDATE linkedin_accounts SET live_post = ${f.livePost} WHERE email = ${k}`);
}
export async function deleteLinkedin(email: string): Promise<void> {
  await ensure();
  await db.execute(sql`DELETE FROM linkedin_accounts WHERE email = ${keyOf(email)}`);
}

/** Usable for Go live: a chosen profile or Page and a token with time left. */
export const linkedinReady = (a: LinkedinAccount | null): a is LinkedinAccount =>
  !!a && !!a.urn && !!a.accessToken && Date.parse(a.expiresAt) > Date.now() + 60_000;
/** A week before the token runs out, we ask them to reconnect. */
export const reconnectSoon = (a: LinkedinAccount | null) => !!a && !!a.expiresAt && Date.parse(a.expiresAt) - Date.now() < 7 * DAY;

// --- LinkedIn calls -------------------------------------------------------------------------------------------------

/** LinkedIn's own words for a failure, never the token. */
class LinkedinError extends Error { constructor(message: string, public status = 502) { super(message); } }
async function li<T>(path: string, token: string, init: RequestInit = {}): Promise<{ body: T; headers: Headers }> {
  const res = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "X-Restli-Protocol-Version": "2.0.0", ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw new LinkedinError(`LinkedIn ${res.status}: ${String((body as { message?: string }).message ?? "").slice(0, 200)}`, res.status);
  return { body, headers: res.headers };
}

async function exchangeCode(code: string, redirectUri: string): Promise<{ access_token: string; expires_in: number; scope?: string }> {
  const res = await fetch(`${OAUTH}/accessToken`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: clientId(), client_secret: clientSecret() }),
    signal: AbortSignal.timeout(10_000),
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; scope?: string; error_description?: string };
  if (!res.ok || !j.access_token) throw new LinkedinError(`LinkedIn sign-in: ${j.error_description ?? res.status}`);
  return { access_token: j.access_token, expires_in: Number(j.expires_in) || 60 * 86_400, scope: j.scope };
}

/** The signed-in person: /v2/me with r_liteprofile, or /v2/userinfo when the app has OpenID instead. */
async function whoAmI(token: string): Promise<{ urn: string; name: string }> {
  try {
    const { body } = await li<{ id?: string; localizedFirstName?: string; localizedLastName?: string }>("/me", token);
    if (body.id) return { urn: `urn:li:person:${body.id}`, name: [body.localizedFirstName, body.localizedLastName].filter(Boolean).join(" ") };
  } catch { /* try OpenID */ }
  const { body } = await li<{ sub?: string; name?: string }>("/userinfo", token);
  if (!body.sub) throw new LinkedinError("LinkedIn didn't say who signed in.");
  return { urn: `urn:li:person:${body.sub}`, name: body.name ?? "" };
}

/** Pages this person is an approved admin of. */
async function myPages(token: string): Promise<{ urn: string; name: string }[]> {
  const q = "/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&projection=(elements*(organization~(localizedName)))";
  const { body } = await li<{ elements?: { organization?: string; "organization~"?: { localizedName?: string } }[] }>(q, token);
  return (body.elements ?? []).filter((e) => e.organization).map((e) => ({ urn: String(e.organization), name: e["organization~"]?.localizedName ?? "" }));
}

/** Register a live event; returns its asset and the ingest address (RTMPS when offered: LinkedIn prefers it). */
export async function registerLive(token: string, owner: string): Promise<{ asset: string; url: string }> {
  const { body } = await li<{ value?: { asset?: string; ingestUrls?: { ingestProtocol?: string; url?: string }[] } }>(
    "/liveAssetActions?action=register",
    token,
    { method: "POST", body: JSON.stringify({ registerLiveEventRequest: { owner, recipes: ["urn:li:digitalmediaRecipe:feedshare-live-video"], region: "EAST_US_NORTH", autoCaptionLanguageTag: "en-US" } }) },
  );
  const urls = body.value?.ingestUrls ?? [];
  const url = (urls.find((u) => u.ingestProtocol === "RTMPS") ?? urls.find((u) => u.ingestProtocol === "RTMP"))?.url ?? "";
  if (!body.value?.asset || !url) throw new LinkedinError("LinkedIn gave no address to stream to.");
  return { asset: body.value.asset, url };
}

async function liveStatus(token: string, asset: string): Promise<string> {
  const id = asset.split(":").pop();
  const { body } = await li<{ recipes?: { recipe?: string; status?: string }[] }>(`/assets/${id}`, token);
  return (body.recipes ?? []).find((r) => r.recipe === "urn:li:digitalmediaRecipe:feedshare-live-video")?.status ?? "";
}

async function postLive(token: string, author: string, asset: string, text: string): Promise<string> {
  const { headers } = await li("/ugcPosts", token, {
    method: "POST",
    headers: { "X-RestLi-Method": "Create" },
    body: JSON.stringify({
      author,
      lifecycleState: "PUBLISHED",
      specificContent: { "com.linkedin.ugc.ShareContent": { shareCommentary: { text }, shareMediaCategory: "LIVE_VIDEO", media: [{ status: "READY", media: asset }] } },
      visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
    }),
  });
  return headers.get("x-restli-id") ?? headers.get("x-linkedin-id") ?? "";
}

async function endLive(token: string, asset: string): Promise<void> {
  await li("/liveAssetActions?action=end", token, { method: "POST", body: JSON.stringify({ asset }) });
}

async function revoke(token: string): Promise<void> {
  await fetch(`${OAUTH}/revoke`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), token }),
    signal: AbortSignal.timeout(8_000),
  }).catch(() => undefined);
}

/** For tests: wait between status checks. */
export const timing = { pollMs: 4_000, pollFor: 60_000, endAfterMs: 10_000 };
const background = (work: Promise<unknown>) => { try { waitUntil(work); } catch { /* not on Vercel: it runs on */ } };

// --- The Go live hook -----------------------------------------------------------------------------------------------

/**
 * Step 1 of Go live: when this person has LinkedIn connected and on, register an event and hand back its address for
 * the egress. null when LinkedIn isn't part of this one, or when it failed (logged; the rest still goes out).
 */
export async function linkedinTarget(email: string, adminEmail?: string | null): Promise<{ url: string } | null> {
  try {
    if (!(await canUseLinkedin(email, adminEmail))) return null;
    const a = await getLinkedin(email);
    if (!linkedinReady(a) || !a.on) return null;
    const { asset, url } = await registerLive(a.accessToken, a.urn);
    await setFields(email, { liveAsset: asset, liveAt: now(), livePost: "" });
    return { url };
  } catch (e) {
    console.warn("[linkedin] register failed:", email, (e as Error).message);
    return null;
  }
}

/**
 * Step 2, after the egress starts: wait until LinkedIn sees the stream, then post the live video. LinkedIn wants the
 * post as soon as ingest starts. In the background, so Go live answers at once.
 */
export function linkedinAfterStart(email: string, title: string): void {
  background((async () => {
    const a = await getLinkedin(email);
    if (!a?.liveAsset || !a.accessToken) return;
    const until = Date.now() + timing.pollFor;
    let status = "";
    while (Date.now() < until) {
      status = await liveStatus(a.accessToken, a.liveAsset).catch(() => "");
      if (status === "AVAILABLE") break;
      await sleep(timing.pollMs);
    }
    if (status !== "AVAILABLE") { console.warn("[linkedin] the stream never showed as live:", email, status || "no status"); return; }
    const text = `${title.trim() || "Live now"}\n\nLive on MilitaryVoices.io`.slice(0, 2900);
    const post = await postLive(a.accessToken, a.urn, a.liveAsset, text);
    await setFields(email, { livePost: post || "posted" });
  })().catch((e) => console.warn("[linkedin] post failed:", email, (e as Error).message)));
}

/** On Stop: LinkedIn asks for ten seconds after the stream ends, then the end call. */
export function linkedinStop(email: string): void {
  if (!isLinkedinConfigured()) return;
  background((async () => {
    const a = await getLinkedin(email);
    if (!a?.liveAsset || !a.accessToken) return;
    await sleep(timing.endAfterMs);
    await endLive(a.accessToken, a.liveAsset);
    await setFields(email, { liveAsset: "", liveAt: "", livePost: "" });
  })().catch((e) => console.warn("[linkedin] end failed:", email, (e as Error).message)));
}

// --- Sign-in state: signed, so a callback can't be replayed for someone else ------------------------------------------

const stateKey = () => process.env.SESSION_SECRET || "dev-only-insecure-secret-change-me";
const mac = (s: string) => createHmac("sha256", stateKey()).update(`linkedin-state:${s}`).digest("base64url");
export function makeState(email: string, kind: Kind, then: string): string {
  const body = Buffer.from(JSON.stringify({ e: keyOf(email), k: kind, t: then, n: randomBytes(8).toString("hex"), x: Date.now() + 30 * 60_000 })).toString("base64url");
  return `${body}.${mac(body)}`;
}
export function readState(state: string): { e: string; k: Kind; t: string } | null {
  const [body, sig] = state.split(".");
  if (!body || !sig) return null;
  const want = Buffer.from(mac(body)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const v = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { e: string; k: Kind; t: string; x: number };
    return v.x > Date.now() && (v.k === "member" || v.k === "org") ? v : null;
  } catch { return null; }
}

// --- Routes ---------------------------------------------------------------------------------------------------------

/** What the client sees: never a token. */
export async function linkedinStatus(email: string, adminEmail?: string | null) {
  const can = await canUseLinkedin(email, adminEmail);
  const a = can ? await getLinkedin(email) : null;
  return {
    can,
    connected: !!a?.accessToken,
    kind: a?.kind ?? null,
    name: a?.name ?? "",
    // A Page connection with more than one Page waits for the pick.
    pages: a && a.kind === "org" && !a.urn ? a.pages : [],
    on: a?.on ?? false,
    ready: linkedinReady(a),
    expiresAt: a?.expiresAt || null,
    reconnectSoon: reconnectSoon(a),
    live: !!a?.liveAsset,
  };
}

/** For System health: no LinkedIn calls (they count against the day's 100). */
export async function linkedinHealth(): Promise<{ state: "ok" | "down" | "off"; detail: string }> {
  if (!isLinkedinConfigured()) return { state: "off", detail: "Not set up (LINKEDIN_CLIENT_ID)" };
  const a = await getAccess();
  if (a.mode === "off") return { state: "off", detail: "Switched off (Admin: linkedin access)" };
  const all = await listLinkedin();
  const expired = all.filter((x) => x.accessToken && Date.parse(x.expiresAt) <= Date.now());
  const soon = all.filter((x) => reconnectSoon(x) && !expired.includes(x));
  const head = `${a.mode === "all" ? "Open to everyone" : "Admins and the named list"} · ${all.length} connected`;
  const tail = [expired.length ? `${expired.length} need to reconnect` : "", soon.length ? `${soon.length} reconnect within a week` : ""].filter(Boolean).join(", ");
  return { state: expired.length ? "down" : "ok", detail: tail ? `${head}; ${tail}` : head };
}

export function registerLinkedin(app: Express, requireHostSession: RequestHandler, requireAdmin: RequestHandler): void {
  const me = (req: Request) => (getSessionEmail(req) ?? "").toLowerCase().trim();
  const landing = (then: string, result: string) => (then === "studio" ? `/my-studio?linkedin=${result}` : `/host/dashboard/integrations?linkedin=${result}`);

  app.get("/api/host/linkedin", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await linkedinStatus(me(req), getAdminEmail(req)));
  });

  /** Starts the sign-in. kind=member (their profile) or kind=org (a Page they run); then=studio brings them back to it. */
  app.get("/api/host/linkedin/connect", requireHostSession, async (req, res) => {
    const email = me(req);
    if (!(await canUseLinkedin(email, getAdminEmail(req)))) return res.status(403).json({ message: "LinkedIn isn't open for your account yet." });
    const kind: Kind = req.query.kind === "org" ? "org" : "member";
    const then = req.query.then === "studio" ? "studio" : "";
    const a = await getAccess();
    const url = `${OAUTH}/authorization?${new URLSearchParams({ response_type: "code", client_id: clientId(), redirect_uri: callbackFor(req), state: makeState(email, kind, then), scope: kind === "org" ? a.orgScopes : a.memberScopes })}`;
    if (req.query.json === "1") return res.json({ url });
    res.redirect(url);
  });

  app.get("/api/linkedin/callback", async (req, res) => {
    const st = readState(String(req.query.state ?? ""));
    const then = st?.t ?? "";
    // Turned down on LinkedIn's screen, a state that doesn't check out, or signed in as someone else here.
    if (!st || req.query.error || !req.query.code || st.e !== me(req)) return res.redirect(landing(then, req.query.error ? "cancelled" : "failed"));
    try {
      const t = await exchangeCode(String(req.query.code), callbackFor(req));
      const expiresAt = new Date(Date.now() + t.expires_in * 1000).toISOString();
      if (st.k === "member") {
        const who = await whoAmI(t.access_token);
        await saveConnection(st.e, { kind: "member", urn: who.urn, name: who.name, accessToken: t.access_token, expiresAt, pages: [] });
        return res.redirect(landing(then, "connected"));
      }
      const pages = await myPages(t.access_token);
      if (!pages.length) return res.redirect(landing(then, "noPage"));
      // One Page: that's the one. More: they pick (POST /api/host/linkedin/page).
      const one = pages.length === 1 ? pages[0] : null;
      await saveConnection(st.e, { kind: "org", urn: one?.urn ?? "", name: one?.name ?? "", accessToken: t.access_token, expiresAt, pages });
      res.redirect(landing(then, one ? "connected" : "choosePage"));
    } catch (e) {
      console.error("[linkedin] connect failed:", (e as Error).message);
      res.redirect(landing(then, "failed"));
    }
  });

  /** { urn }: which of their Pages goes live. */
  app.post("/api/host/linkedin/page", requireHostSession, async (req, res) => {
    const email = me(req);
    const a = await getLinkedin(email);
    const page = a?.kind === "org" ? a.pages.find((p) => p.urn === String(req.body?.urn ?? "")) : undefined;
    if (!page) return res.status(400).json({ message: "Pick one of the Pages you run." });
    await setFields(email, { urn: page.urn, name: page.name });
    res.json(await linkedinStatus(email, getAdminEmail(req)));
  });

  /** { on }: whether Go live includes LinkedIn. */
  app.put("/api/host/linkedin", requireHostSession, async (req, res) => {
    const email = me(req);
    if (!(await getLinkedin(email))) return res.status(404).json({ message: "Connect LinkedIn first." });
    await setFields(email, { on: req.body?.on === true });
    res.json(await linkedinStatus(email, getAdminEmail(req)));
  });

  /** Disconnect: LinkedIn is asked to revoke the token, and we delete it at once. */
  app.delete("/api/host/linkedin", requireHostSession, async (req, res) => {
    const email = me(req);
    const a = await getLinkedin(email);
    if (a?.accessToken) await revoke(a.accessToken);
    await deleteLinkedin(email);
    res.json(await linkedinStatus(email, getAdminEmail(req)));
  });

  const platformOnly: RequestHandler = (req, res, next) =>
    (req as { studioHost?: unknown }).studioHost || (req as { eventAdmin?: unknown }).eventAdmin ? res.status(403).json({ message: "Admins only." }) : next();
  const adminView = async () => {
    const a = await getAccess();
    const all = await listLinkedin();
    return { ...a, configured: isLinkedinConfigured(), callback: LINKEDIN_CALLBACK, accounts: all.map((x) => ({ email: x.email, kind: x.kind, name: x.name, ready: linkedinReady(x), expiresAt: x.expiresAt, live: !!x.liveAsset })) };
  };
  app.get("/api/admin/linkedin/access", requireAdmin, platformOnly, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await adminView());
  });
  /** { mode: "off" | "list" | "all", emails?: [...], memberScopes?, orgScopes? }: what isn't sent stays. */
  app.put("/api/admin/linkedin/access", requireAdmin, platformOnly, async (req, res) => {
    const cur = await getAccess();
    const b = req.body ?? {};
    if (b.mode !== undefined && !["off", "list", "all"].includes(b.mode)) return res.status(400).json({ message: "mode is off, list or all." });
    const scopes = (v: unknown, d: string) => (typeof v === "string" && /^[a-z_]+( [a-z_]+)*$/i.test(v.trim()) ? v.trim() : d);
    const next: Access = {
      mode: b.mode ?? cur.mode,
      emails: Array.isArray(b.emails) ? Array.from(new Set((b.emails as unknown[]).map((e) => String(e).trim().toLowerCase()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))).slice(0, 200) : cur.emails,
      memberScopes: scopes(b.memberScopes, cur.memberScopes),
      orgScopes: scopes(b.orgScopes, cur.orgScopes),
    };
    await storage.setSetting(ACCESS, JSON.stringify(next));
    res.json(await adminView());
  });
}
