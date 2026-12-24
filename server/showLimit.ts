// How many open shows each plan includes (Andrew via PM, 24 Dec 2026: "on Free offer 1 show, Scale 2, and Pro 3").
// An archived show isn't open, and one forwarded to another host isn't ours any more: neither counts.
import type { Express, RequestHandler } from "express";
import { sql } from "drizzle-orm";
import { db, storage, schemaIsReady } from "./storage.js";
import { isOwnerAccount } from "./studioHours.js";
import { SHOWS } from "../shared/tokens.js";

export type ShowPlan = keyof typeof SHOWS;
/** Our own test account's Studio, by its number. */
const TEST_STUDIO = 13;
const norm = (e: string) => e.trim().toLowerCase();
const rowsIn = <T,>(r: unknown): T[] => ((r as { rows?: T[] }).rows ?? (r as T[]));

/** The plan they have now: a gifted one counts, and so does one with a late payment. */
export async function showPlanOf(email: string): Promise<ShowPlan> {
  if (isOwnerAccount(email)) return "pro";
  const [s] = rowsIn<{ plan: string }>(await db.execute(sql`select plan from postify_subscriptions where lower(trim(email)) = ${norm(email)} and status in ('active', 'trialing', 'past_due', 'comped') limit 1`));
  return s?.plan === "pro" ? "pro" : s?.plan === "creator" ? "creator" : "growth";
}
/** Accounts with no limit, admins aside: Studio Test and the Marine OCS Blog account. */
async function openAccounts(): Promise<Set<string>> {
  const out = new Set(rowsIn<{ email: string }>(await db.execute(sql`select lower(trim(owner_email)) as email from personal_studios where id = ${TEST_STUDIO}`)).map((r) => r.email));
  try {
    const v = JSON.parse((await storage.getSetting("newsletter:only")) || "[]") as { email?: string }[];
    if (Array.isArray(v)) for (const a of v) if (a?.email) out.add(norm(a.email));
  } catch { /* that list isn't readable */ }
  return out;
}
export async function noShowLimit(email: string, open?: Set<string>): Promise<boolean> {
  const e = norm(email);
  return (open ?? (await openAccounts())).has(e) || (await storage.isAdminEmail(e));
}

/** How many accounts have 1, 2, 3 or more open shows on each plan, and how many are over their number. Numbers only. */
export async function showCounts() {
  await schemaIsReady();
  const list = rowsIn<{ email: string; n: number }>(await db.execute(sql`select lower(trim(email)) as email, count(*)::int as n from hosted_shows where archived_at = '' and new_feed_url = '' group by 1`));
  const open = await openAccounts(), blank = () => ({ one: 0, two: 0, three: 0, more: 0, over: 0 });
  const plans = { growth: blank(), creator: blank(), pro: blank() }, notLimited = blank();
  for (const { email, n } of list) {
    const count = Number(n), plan = await showPlanOf(email), free = await noShowLimit(email, open), to = free ? notLimited : plans[plan];
    to[count === 1 ? "one" : count === 2 ? "two" : count === 3 ? "three" : "more"]++;
    if (!free && count > SHOWS[plan]) to.over++;
  }
  return { plans, notLimited, over: plans.growth.over + plans.creator.over + plans.pro.over };
}

export function registerShowLimit(app: Express, requireAdmin: RequestHandler): void {
  /** Numbers only, no names: who the limit would reach. */
  app.get("/api/admin/show-limit", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ limits: SHOWS, counts: await showCounts() });
  });
}
