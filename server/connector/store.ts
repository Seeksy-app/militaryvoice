// MilitaryVoices for Claude and ChatGPT (step 1, reads only; Andrew 28 Nov 2026: "Yes, all four", then "Yes, all
// three" to the spec in the shared notes, connector-spec-28nov.md). The connector's own tables, the switch it sits
// behind, and the one "Scale or Pro" check. Tokens are only ever stored as SHA-256 hashes.
import crypto from "node:crypto";
import { sql } from "drizzle-orm";
import { db, storage } from "../storage.js";
import { CALLBACK_ORIGIN } from "../origins.js";

/** The issuer and the connector address saved in Claude and ChatGPT: they stay on militaryvoices.ai (origins.ts). */
export const ORIGIN = CALLBACK_ORIGIN;
/** The connector's address, the one the creator pastes into Claude or ChatGPT. */
export const RESOURCE = `${ORIGIN}/mcp`;

export const now = () => Date.now();
export const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");
export const newToken = (prefix: string, bytes = 32) => `${prefix}_${crypto.randomBytes(bytes).toString("base64url")}`;
export const rows = <T = Record<string, unknown>>(r: unknown): T[] => ((r as { rows?: T[] }).rows ?? (r as T[]));

let ready: Promise<void> | null = null;
export function ensure(): Promise<void> {
  return (ready ??= (async () => {
    // A dynamically registered app (RFC 7591). Apps that use a client ID document never get a row.
    await db.execute(sql`CREATE TABLE IF NOT EXISTS connector_clients (
      client_id TEXT PRIMARY KEY, secret_hash TEXT NOT NULL DEFAULT '', app TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
      redirect_uris TEXT NOT NULL DEFAULT '[]', created_at BIGINT NOT NULL)`);
    // One creator's yes to one app. Revoked = every token under it stops at once.
    await db.execute(sql`CREATE TABLE IF NOT EXISTS connector_grants (
      id SERIAL PRIMARY KEY, email TEXT NOT NULL, app TEXT NOT NULL, client_id TEXT NOT NULL, scopes TEXT NOT NULL DEFAULT '',
      created_at BIGINT NOT NULL, last_used_at BIGINT NOT NULL DEFAULT 0, revoked_at BIGINT NOT NULL DEFAULT 0)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS connector_grants_email_idx ON connector_grants (email)`);
    // kind: code (60 s, once) | access (1 h) | refresh (30 d, rotated on use).
    await db.execute(sql`CREATE TABLE IF NOT EXISTS connector_tokens (
      hash TEXT PRIMARY KEY, grant_id INTEGER NOT NULL, kind TEXT NOT NULL, expires_at BIGINT NOT NULL,
      used_at BIGINT NOT NULL DEFAULT 0, revoked_at BIGINT NOT NULL DEFAULT 0,
      challenge TEXT NOT NULL DEFAULT '', redirect_uri TEXT NOT NULL DEFAULT '', created_at BIGINT NOT NULL)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS connector_tokens_grant_idx ON connector_tokens (grant_id)`);
    // Every tool call: which tool, whether it worked, how long. Never what was asked or answered.
    await db.execute(sql`CREATE TABLE IF NOT EXISTS connector_calls (
      id SERIAL PRIMARY KEY, grant_id INTEGER NOT NULL, email TEXT NOT NULL, tool TEXT NOT NULL, ok INTEGER NOT NULL,
      ms INTEGER NOT NULL DEFAULT 0, at BIGINT NOT NULL)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS connector_calls_email_at_idx ON connector_calls (email, at)`);
  })().catch((e) => { ready = null; throw e; }));
}

/**
 * The switch (`connector:mode`): "" or "off" = nobody, "test" = only the emails in `connector:testers` (comma list),
 * "on" = every Scale and Pro account. Read at most every 30 s per server.
 */
let mode: { at: number; mode: string; testers: Set<string> } | null = null;
async function readMode() {
  if (mode && now() - mode.at < 30_000) return mode;
  const [m, t] = await Promise.all([storage.getSetting("connector:mode").catch(() => null), storage.getSetting("connector:testers").catch(() => null)]);
  mode = { at: now(), mode: (m ?? "").trim(), testers: new Set((t ?? "").split(/[\s,]+/).map((x) => x.trim().toLowerCase()).filter(Boolean)) };
  return mode;
}
/** Is the connector open at all (for the sign-in service's own pages)? */
export async function connectorOpen(): Promise<boolean> {
  const m = await readMode();
  return m.mode === "on" || m.mode === "test";
}
/** Is it open to this creator? */
export async function connectorOpenTo(email: string): Promise<boolean> {
  const m = await readMode();
  return m.mode === "on" || (m.mode === "test" && m.testers.has(email.trim().toLowerCase()));
}

/** Scale ("creator") or Pro, in good standing: the same rule as the Lori guide's onPaidPlan. */
export async function onScaleOrPro(email: string): Promise<{ ok: boolean; plan: "growth" | "scale" | "pro" }> {
  const sub = await storage.getSubscription(email.trim().toLowerCase()).catch(() => undefined);
  const live = !!sub && ["active", "trialing", "past_due"].includes(String(sub.status));
  if (!live || !sub) return { ok: false, plan: "growth" };
  if (sub.plan === "pro") return { ok: true, plan: "pro" };
  if (sub.plan === "creator") return { ok: true, plan: "scale" };
  return { ok: false, plan: "growth" };
}

/** Where an app may send people back after the yes (Andrew, 28 Nov: Claude, ChatGPT and Claude Code only). */
export type App = "claude" | "chatgpt" | "claude-code";
export const APP_NAME: Record<App, string> = { claude: "Claude", chatgpt: "ChatGPT", "claude-code": "Claude Code" };
export function appForRedirect(uri: string): App | null {
  let u: URL;
  try { u = new URL(uri); } catch { return null; }
  if (u.username || u.password || u.hash) return null;
  if (u.protocol === "https:" && (u.host === "claude.ai" || u.host === "claude.com") && u.pathname === "/api/mcp/auth_callback" && !u.search) return "claude";
  if (u.protocol === "https:" && u.host === "chatgpt.com" && !u.search && (u.pathname === "/connector_platform_oauth_redirect" || /^\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/.test(u.pathname))) return "chatgpt";
  // Claude Code signs in through a loopback address on any port.
  if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) return "claude-code";
  return null;
}
/** One app per client: every return address it lists must be the same app. */
export function appForRedirects(uris: unknown): App | null {
  if (!Array.isArray(uris) || !uris.length || uris.length > 10) return null;
  const apps = new Set(uris.map((x) => (typeof x === "string" ? appForRedirect(x) : null)));
  if (apps.size !== 1 || apps.has(null)) return null;
  return Array.from(apps)[0];
}

/** Per account: 30 tool calls a minute and 1,000 a day; Discovery 10 searches a day. */
export const LIMITS = { perMinute: 30, perDay: 1000, discoveryPerDay: 10 } as const;
export async function overLimit(email: string, tool: string): Promise<string | null> {
  await ensure();
  const t = now();
  const [c] = rows<{ m: string | number; d: string | number; disc: string | number }>(await db.execute(sql`
    select count(*) filter (where at > ${t - 60_000}) as m, count(*) as d,
           count(*) filter (where tool = 'discovery_search') as disc
    from connector_calls where email = ${email} and at > ${t - 86_400_000}`));
  if (Number(c?.m ?? 0) >= LIMITS.perMinute) return "That's a lot of requests in a minute. Wait a moment and try again.";
  if (Number(c?.d ?? 0) >= LIMITS.perDay) return "This account has reached today's limit for Claude and ChatGPT. It resets over the next 24 hours.";
  if (tool === "discovery_search" && Number(c?.disc ?? 0) >= LIMITS.discoveryPerDay) return `Discovery searches from Claude and ChatGPT are limited to ${LIMITS.discoveryPerDay} a day. You can keep searching on the Discover page.`;
  return null;
}
export async function logCall(grantId: number, email: string, tool: string, ok: boolean, ms: number): Promise<void> {
  await ensure();
  await db.execute(sql`insert into connector_calls (grant_id, email, tool, ok, ms, at) values (${grantId}, ${email}, ${tool}, ${ok ? 1 : 0}, ${Math.round(ms)}, ${now()})`);
}
