// The sign-in service Claude and ChatGPT use to reach a creator's account (OAuth 2.1 as the MCP authorization spec
// asks: PKCE S256, dynamic registration or a client ID document, short access tokens, rotating refresh tokens). We
// never see their AI password, and they never see ours: the creator signs in on our page and presses Allow.
import crypto from "node:crypto";
import type { Express, Request, Response, RequestHandler } from "express";
import { sql } from "drizzle-orm";
import { db } from "../storage.js";
import { getSessionEmail } from "../session.js";
import { OWN_ORIGINS } from "../origins.js";
import { APP_NAME, ORIGIN, RESOURCE, appForRedirect, appForRedirects, connectorOpen, connectorOpenTo, ensure, hash, newToken, now, onScaleOrPro, rows, type App } from "./store.js";

const SCOPE = "mv.read";
const SCOPES = [SCOPE, "offline_access"];
const CODE_MS = 60_000;
const ACCESS_S = 3600;
const REFRESH_MS = 30 * 86_400_000;
const SECRET = process.env.SESSION_SECRET || "dev-only-insecure-secret-change-me";

const noStore = (res: Response) => res.set({ "Cache-Control": "no-store", Pragma: "no-cache" });
const oauthError = (res: Response, status: number, error: string, description: string) => noStore(res).status(status).json({ error, error_description: description });
const str = (v: unknown, n = 2048) => (typeof v === "string" ? v.slice(0, n) : "");

export const protectedResourceMetadata = () => ({
  resource: RESOURCE,
  authorization_servers: [ORIGIN],
  scopes_supported: SCOPES,
  bearer_methods_supported: ["header"],
  resource_name: "MilitaryVoices",
  resource_documentation: `${ORIGIN}/help`,
});
const authServerMetadata = () => ({
  issuer: ORIGIN,
  authorization_endpoint: `${ORIGIN}/oauth/authorize`,
  token_endpoint: `${ORIGIN}/oauth/token`,
  registration_endpoint: `${ORIGIN}/oauth/register`,
  revocation_endpoint: `${ORIGIN}/oauth/revoke`,
  scopes_supported: SCOPES,
  response_types_supported: ["code"],
  response_modes_supported: ["query"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
  revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
  client_id_metadata_document_supported: true,
  // RFC 9207: `iss` comes back on every redirect, so ChatGPT can use its one fixed return address.
  authorization_response_iss_parameter_supported: true,
  service_documentation: `${ORIGIN}/help`,
});

/* ── Clients: a registered row, or a client ID document at an https address ─────────────────────────────────── */

type Client = { clientId: string; app: App; name: string; redirectUris: string[]; secretHash: string };
// Only the AI companies' own sites may host a client ID document we fetch (no fetching arbitrary addresses).
const CIMD_HOSTS = new Set(["claude.ai", "claude.com", "www.claude.com", "anthropic.com", "www.anthropic.com", "chatgpt.com", "openai.com", "www.openai.com"]);
const cimdCache = new Map<string, { at: number; client: Client | null }>();

async function fetchClientDocument(clientId: string): Promise<Client | null> {
  let u: URL;
  try { u = new URL(clientId); } catch { return null; }
  if (u.protocol !== "https:" || !CIMD_HOSTS.has(u.host) || u.pathname === "/") return null;
  const hit = cimdCache.get(clientId);
  if (hit && now() - hit.at < 3_600_000) return hit.client;
  let client: Client | null = null;
  try {
    const r = await fetch(clientId, { headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(5000) });
    const text = r.ok ? await r.text() : "";
    if (text.length < 20_000) {
      const doc = JSON.parse(text) as { client_id?: string; client_name?: string; redirect_uris?: unknown };
      const app = doc.client_id === clientId ? appForRedirects(doc.redirect_uris) : null;
      if (app) client = { clientId, app, name: str(doc.client_name, 80), redirectUris: doc.redirect_uris as string[], secretHash: "" };
    }
  } catch { client = null; }
  cimdCache.set(clientId, { at: now(), client });
  return client;
}

async function getClient(clientId: string): Promise<Client | null> {
  if (!clientId) return null;
  if (clientId.startsWith("https://")) return fetchClientDocument(clientId);
  await ensure();
  const [r] = rows<{ client_id: string; app: string; name: string; redirect_uris: string; secret_hash: string }>(
    await db.execute(sql`select client_id, app, name, redirect_uris, secret_hash from connector_clients where client_id = ${clientId}`));
  if (!r) return null;
  let uris: string[] = [];
  try { uris = JSON.parse(r.redirect_uris) as string[]; } catch { uris = []; }
  return { clientId: r.client_id, app: r.app as App, name: r.name, redirectUris: uris, secretHash: r.secret_hash };
}

/** A loopback return address matches on everything but the port (RFC 8252), as Claude Code picks a free port. */
function redirectAllowed(client: Client, uri: string): boolean {
  if (appForRedirect(uri) !== client.app) return false;
  if (client.redirectUris.includes(uri)) return true;
  if (client.app !== "claude-code") return false;
  const strip = (x: string) => { try { const u = new URL(x); u.port = ""; return u.toString(); } catch { return ""; } };
  return client.redirectUris.some((x) => strip(x) === strip(uri));
}

/** client_secret_basic / _post for apps that registered with a secret; public apps (PKCE only) send none. */
function clientAuth(req: Request): { id: string; secret: string } {
  const h = req.get("authorization") ?? "";
  if (/^basic /i.test(h)) {
    const [id, secret] = Buffer.from(h.slice(6), "base64").toString("utf8").split(":");
    return { id: decodeURIComponent(id ?? ""), secret: decodeURIComponent(secret ?? "") };
  }
  return { id: str(req.body?.client_id), secret: str(req.body?.client_secret) };
}
const secretOk = (client: Client, secret: string) =>
  !client.secretHash || (!!secret && crypto.timingSafeEqual(Buffer.from(hash(secret)), Buffer.from(client.secretHash)));

/* ── The request we carry to our own consent page: signed, 10 minutes, no row until the yes ────────────────── */

type Pending = { c: string; r: string; ch: string; s: string; app: App; exp: number };
const sign = (body: string) => crypto.createHmac("sha256", SECRET).update(`connector-request:${body}`).digest("base64url");
function packRequest(p: Pending): string {
  const body = Buffer.from(JSON.stringify(p)).toString("base64url");
  return `${body}.${sign(body)}`;
}
export function readRequest(token: string): Pending | null {
  const [body, mac] = String(token ?? "").split(".");
  if (!body || !mac) return null;
  const want = sign(body);
  if (mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Pending;
    return p.exp > now() ? p : null;
  } catch { return null; }
}
function backTo(redirectUri: string, params: Record<string, string>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  u.searchParams.set("iss", ORIGIN);
  return u.toString();
}

/** A plain page for the errors we must not send back to an app (an unknown app or return address). */
function errorPage(res: Response, status: number, line: string) {
  noStore(res).status(status).type("html").send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MilitaryVoices</title><body style="font:15px/1.5 system-ui,sans-serif;max-width:480px;margin:15vh auto;padding:0 16px;color:#0c1b33"><h1 style="font-size:20px;color:#053877">MilitaryVoices</h1><p>${line}</p><p><a href="${ORIGIN}/host/dashboard" style="color:#053877">Go to your dashboard</a></p></body>`);
}

/* ── Tokens ───────────────────────────────────────────────────────────────────────────────────────────────── */

async function issueTokens(grantId: number): Promise<{ access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string }> {
  const access = newToken("mva");
  const refresh = newToken("mvr");
  const t = now();
  await db.execute(sql`insert into connector_tokens (hash, grant_id, kind, expires_at, created_at) values
    (${hash(access)}, ${grantId}, 'access', ${t + ACCESS_S * 1000}, ${t}), (${hash(refresh)}, ${grantId}, 'refresh', ${t + REFRESH_MS}, ${t})`);
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_S, refresh_token: refresh, scope: SCOPES.join(" ") };
}
export async function revokeGrant(grantId: number): Promise<void> {
  const t = now();
  await db.execute(sql`update connector_grants set revoked_at = ${t} where id = ${grantId} and revoked_at = 0`);
  await db.execute(sql`update connector_tokens set revoked_at = ${t} where grant_id = ${grantId} and revoked_at = 0`);
}

export type Caller = { email: string; grantId: number; app: App };
/** The creator behind a bearer token, or null (expired, revoked, disconnected or unknown). */
export async function callerFor(req: Request): Promise<Caller | null> {
  const m = /^Bearer\s+(\S+)$/i.exec(req.get("authorization") ?? "");
  if (!m) return null;
  await ensure();
  const [r] = rows<{ grant_id: number; email: string; app: string; last_used_at: string | number }>(await db.execute(sql`
    select t.grant_id, g.email, g.app, g.last_used_at from connector_tokens t join connector_grants g on g.id = t.grant_id
    where t.hash = ${hash(m[1])} and t.kind = 'access' and t.revoked_at = 0 and g.revoked_at = 0 and t.expires_at > ${now()}`));
  if (!r) return null;
  if (now() - Number(r.last_used_at) > 60_000) void db.execute(sql`update connector_grants set last_used_at = ${now()} where id = ${r.grant_id}`).catch(() => {});
  return { email: r.email, grantId: Number(r.grant_id), app: r.app as App };
}

/* ── Routes ───────────────────────────────────────────────────────────────────────────────────────────────── */

export function registerConnectorOAuth(app: Express, requireHostSession: RequestHandler): void {
  const closed = async (res: Response) => { if (await connectorOpen()) return false; res.status(404).json({ error: "not_found" }); return true; };

  // Discovery documents. Both the bare and the path-suffixed (RFC 9728 / 8414) addresses answer.
  for (const p of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]) {
    app.get(p, async (_req, res) => { if (await closed(res)) return; res.set("Cache-Control", "public, max-age=300").json(protectedResourceMetadata()); });
  }
  for (const p of ["/.well-known/oauth-authorization-server", "/.well-known/oauth-authorization-server/mcp"]) {
    app.get(p, async (_req, res) => { if (await closed(res)) return; res.set("Cache-Control", "public, max-age=300").json(authServerMetadata()); });
  }

  // Dynamic client registration (RFC 7591).
  app.post("/oauth/register", async (req, res) => {
    if (await closed(res)) return;
    const b = (req.body ?? {}) as Record<string, unknown>;
    const appKind = appForRedirects(b.redirect_uris);
    if (!appKind) return oauthError(res, 400, "invalid_redirect_uri", "Only Claude, ChatGPT and Claude Code can connect to MilitaryVoices.");
    const method = str(b.token_endpoint_auth_method, 40) || "client_secret_basic";
    if (!["none", "client_secret_post", "client_secret_basic"].includes(method)) return oauthError(res, 400, "invalid_client_metadata", "Unsupported token_endpoint_auth_method.");
    const grants = Array.isArray(b.grant_types) ? (b.grant_types as unknown[]).map(String) : ["authorization_code", "refresh_token"];
    if (grants.some((g) => !["authorization_code", "refresh_token"].includes(g))) return oauthError(res, 400, "invalid_client_metadata", "Only authorization_code and refresh_token grants are supported.");
    await ensure();
    const clientId = newToken("mvc", 18);
    const secret = method === "none" ? "" : newToken("mvs");
    const t = now();
    const uris = b.redirect_uris as string[];
    await db.execute(sql`insert into connector_clients (client_id, secret_hash, app, name, redirect_uris, created_at)
      values (${clientId}, ${secret ? hash(secret) : ""}, ${appKind}, ${str(b.client_name, 80)}, ${JSON.stringify(uris)}, ${t})`);
    noStore(res).status(201).json({
      client_id: clientId, client_id_issued_at: Math.floor(t / 1000), ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
      client_name: str(b.client_name, 80) || APP_NAME[appKind], redirect_uris: uris, token_endpoint_auth_method: method,
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], scope: SCOPES.join(" "),
    });
  });

  // The app sends the creator here; we check the request and hand it to our own consent page (/connect).
  app.get("/oauth/authorize", async (req, res) => {
    if (!(await connectorOpen())) return errorPage(res, 404, "Connecting Claude and ChatGPT isn't open yet.");
    const q = req.query as Record<string, unknown>;
    const client = await getClient(str(q.client_id));
    const redirectUri = str(q.redirect_uri);
    // Never redirect to an address we can't vouch for.
    if (!client) return errorPage(res, 400, "This app isn't one that can connect to MilitaryVoices. Only Claude and ChatGPT can, for now.");
    if (!redirectAllowed(client, redirectUri)) return errorPage(res, 400, "That app's return address doesn't match how it registered, so we stopped here to keep your account safe.");
    const state = str(q.state, 1024);
    const fail = (error: string, d: string) => res.redirect(302, backTo(redirectUri, { error, error_description: d, state }));
    if (str(q.response_type) !== "code") return fail("unsupported_response_type", "Only response_type=code.");
    const challenge = str(q.code_challenge, 128);
    if (str(q.code_challenge_method) !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) return fail("invalid_request", "PKCE with S256 is required.");
    const resource = str(q.resource);
    if (resource && resource.replace(/\/+$/, "") !== RESOURCE) return fail("invalid_target", `The resource must be ${RESOURCE}.`);
    const scopes = str(q.scope).split(/\s+/).filter(Boolean);
    if (scopes.some((s) => !SCOPES.includes(s))) return fail("invalid_scope", `Supported scopes: ${SCOPES.join(" ")}.`);
    const token = packRequest({ c: client.clientId, r: redirectUri, ch: challenge, s: state, app: client.app, exp: now() + 10 * 60_000 });
    res.redirect(302, `/connect?req=${encodeURIComponent(token)}`);
  });

  // The consent page asks what it's showing (signed in or not, which app, which plan).
  app.get("/api/host/connect/request", async (req, res) => {
    const p = readRequest(str(req.query.req));
    if (!p) return res.status(400).json({ message: "This link has expired. Go back to Claude or ChatGPT and connect again." });
    const email = getSessionEmail(req);
    if (!email) return res.json({ app: p.app, appName: APP_NAME[p.app], signedIn: false });
    const [plan, open] = await Promise.all([onScaleOrPro(email), connectorOpenTo(email)]);
    res.json({ app: p.app, appName: APP_NAME[p.app], signedIn: true, email, plan: plan.plan, planOk: plan.ok, open });
  });

  // Allow or Cancel. Same-site only (JSON body + Origin check), and only the signed-in creator's own account.
  app.post("/api/host/connect/approve", requireHostSession, async (req, res) => {
    const origin = req.get("origin");
    const localDev = !process.env.VERCEL && !!origin && /^https?:\/\/localhost(:\d+)?$/.test(origin);
    if (origin && origin !== ORIGIN && !OWN_ORIGINS.has(origin) && !localDev) return res.status(403).json({ message: "Not allowed." });
    const p = readRequest(str(req.body?.req));
    if (!p) return res.status(400).json({ message: "This link has expired. Go back to Claude or ChatGPT and connect again." });
    if (req.body?.allow !== true) return res.json({ redirect: backTo(p.r, { error: "access_denied", error_description: "The creator said no.", state: p.s }) });
    const email = String((req as unknown as { hostEmail: string }).hostEmail).toLowerCase();
    if (!(await connectorOpenTo(email))) return res.status(403).json({ message: "Connecting Claude and ChatGPT isn't open on your account yet." });
    if (!(await onScaleOrPro(email)).ok) return res.status(402).json({ message: "This comes with Scale and Pro." });
    await ensure();
    const t = now();
    const [g] = rows<{ id: number }>(await db.execute(sql`insert into connector_grants (email, app, client_id, scopes, created_at)
      values (${email}, ${p.app}, ${p.c}, ${SCOPES.join(" ")}, ${t}) returning id`));
    const code = newToken("mvk");
    await db.execute(sql`insert into connector_tokens (hash, grant_id, kind, expires_at, challenge, redirect_uri, created_at)
      values (${hash(code)}, ${g.id}, 'code', ${t + CODE_MS}, ${p.ch}, ${p.r}, ${t})`);
    res.json({ redirect: backTo(p.r, { code, state: p.s }) });
  });

  app.post("/oauth/token", async (req, res) => {
    if (await closed(res)) return;
    const { id, secret } = clientAuth(req);
    const client = await getClient(id);
    if (!client || !secretOk(client, secret)) return oauthError(res, 401, "invalid_client", "Unknown app or wrong secret.");
    await ensure();
    const grantType = str(req.body?.grant_type);
    const t = now();

    if (grantType === "authorization_code") {
      const code = str(req.body?.code);
      // Single use: the update only succeeds once.
      const [c] = rows<{ grant_id: number; challenge: string; redirect_uri: string; expires_at: string | number }>(await db.execute(sql`
        update connector_tokens set used_at = ${t} where hash = ${hash(code)} and kind = 'code' and used_at = 0 and revoked_at = 0
        returning grant_id, challenge, redirect_uri, expires_at`));
      if (!c || Number(c.expires_at) < t) return oauthError(res, 400, "invalid_grant", "That code has expired or was already used.");
      const [g] = rows<{ client_id: string; revoked_at: string | number }>(await db.execute(sql`select client_id, revoked_at from connector_grants where id = ${c.grant_id}`));
      if (!g || g.client_id !== client.clientId || Number(g.revoked_at)) return oauthError(res, 400, "invalid_grant", "That code belongs to another app.");
      if (str(req.body?.redirect_uri) !== c.redirect_uri) return oauthError(res, 400, "invalid_grant", "redirect_uri doesn't match.");
      const verifier = str(req.body?.code_verifier, 128);
      const want = crypto.createHash("sha256").update(verifier).digest("base64url");
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || want !== c.challenge) return oauthError(res, 400, "invalid_grant", "PKCE check failed.");
      return noStore(res).json(await issueTokens(Number(c.grant_id)));
    }

    if (grantType === "refresh_token") {
      const presented = hash(str(req.body?.refresh_token));
      const [r] = rows<{ grant_id: number; used_at: string | number; revoked_at: string | number; expires_at: string | number; client_id: string; g_revoked: string | number }>(await db.execute(sql`
        select t.grant_id, t.used_at, t.revoked_at, t.expires_at, g.client_id, g.revoked_at as g_revoked
        from connector_tokens t join connector_grants g on g.id = t.grant_id where t.hash = ${presented} and t.kind = 'refresh'`));
      if (!r || r.client_id !== client.clientId) return oauthError(res, 400, "invalid_grant", "Unknown refresh token.");
      // A rotated-out refresh token coming back means it leaked: end the whole connection.
      if (Number(r.used_at)) { await revokeGrant(Number(r.grant_id)); return oauthError(res, 400, "invalid_grant", "This connection was ended for safety. Connect again."); }
      if (Number(r.revoked_at) || Number(r.g_revoked) || Number(r.expires_at) < t) return oauthError(res, 400, "invalid_grant", "This connection has ended. Connect again.");
      const [won] = rows(await db.execute(sql`update connector_tokens set used_at = ${t} where hash = ${presented} and used_at = 0 returning hash`));
      if (!won) return oauthError(res, 400, "invalid_grant", "That refresh token was just used.");
      return noStore(res).json(await issueTokens(Number(r.grant_id)));
    }
    return oauthError(res, 400, "unsupported_grant_type", "Use authorization_code or refresh_token.");
  });

  // RFC 7009. Revoking either token ends the whole connection. Always 200, as the RFC asks.
  app.post("/oauth/revoke", async (req, res) => {
    if (await closed(res)) return;
    const { id, secret } = clientAuth(req);
    const client = await getClient(id);
    if (!client || !secretOk(client, secret)) return oauthError(res, 401, "invalid_client", "Unknown app or wrong secret.");
    await ensure();
    const [r] = rows<{ grant_id: number; client_id: string }>(await db.execute(sql`
      select t.grant_id, g.client_id from connector_tokens t join connector_grants g on g.id = t.grant_id where t.hash = ${hash(str(req.body?.token))}`));
    if (r && r.client_id === client.clientId) await revokeGrant(Number(r.grant_id));
    noStore(res).status(200).json({});
  });

  // Connected apps (Integrations → Coming in): the creator's own connections, newest first.
  app.get("/api/host/connected-apps", requireHostSession, async (req, res) => {
    const email = String((req as unknown as { hostEmail: string }).hostEmail).toLowerCase();
    const [open, plan] = await Promise.all([connectorOpenTo(email), onScaleOrPro(email)]);
    if (!open) return res.json({ open: false, apps: [] });
    await ensure();
    const list = rows<{ id: number; app: string; created_at: string | number; last_used_at: string | number }>(await db.execute(sql`
      select g.id, g.app, g.created_at, g.last_used_at from connector_grants g
      where g.email = ${email} and g.revoked_at = 0
        and exists (select 1 from connector_tokens t where t.grant_id = g.id and t.kind = 'refresh')
      order by g.created_at desc limit 20`));
    res.json({
      open: true, planOk: plan.ok, plan: plan.plan, link: RESOURCE,
      apps: list.map((g) => ({ id: Number(g.id), app: g.app, name: APP_NAME[g.app as App] ?? g.app, connectedAt: new Date(Number(g.created_at)).toISOString(), lastUsedAt: Number(g.last_used_at) ? new Date(Number(g.last_used_at)).toISOString() : "" })),
    });
  });
  app.delete("/api/host/connected-apps/:id", requireHostSession, async (req, res) => {
    const email = String((req as unknown as { hostEmail: string }).hostEmail).toLowerCase();
    await ensure();
    const [g] = rows<{ id: number }>(await db.execute(sql`select id from connector_grants where id = ${Number(req.params.id) || 0} and email = ${email}`));
    if (!g) return res.status(404).json({ message: "That connection is already gone." });
    await revokeGrant(Number(g.id));
    res.json({ ok: true });
  });
}
