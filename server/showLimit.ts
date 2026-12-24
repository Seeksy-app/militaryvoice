// How many open shows each plan includes (Andrew via PM, 24 Dec 2026: "on Free offer 1 show, Scale 2, and Pro 3").
// An archived show isn't open, and one forwarded to another host isn't ours any more: neither counts.
import type { Express, RequestHandler } from "express";
import { sql } from "drizzle-orm";
import { db, storage, schemaIsReady } from "./storage.js";
import { isOwnerAccount } from "./studioHours.js";
import { PLANS, SHOWS } from "../shared/tokens.js";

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

type Runs = Pick<typeof db, "execute">;
/** What the page shows when they're at their number: the words and the one button. */
export type ShowLimit = { max: number; open: number; full: boolean; message: string; button: "plans" | "contact" };
const OVERRIDE = (e: string) => `show-limit:${norm(e)}`;
const some = (n: number) => `${n} show${n === 1 ? "" : "s"}`;

/** Their number, and the plan it comes from. null: no limit. A setting show-limit:<email> (a number, or "unlimited") overrides the plan's. */
export type ShowCap = { max: number; plan: ShowPlan } | null;
export async function showCapOf(email: string): Promise<ShowCap> {
  const e = norm(email), set = ((await storage.getSetting(OVERRIDE(e))) ?? "").trim().toLowerCase();
  if (set === "unlimited") return null;
  const own = /^\d{1,3}$/.test(set) ? Number(set) : null;
  if (own === null && (await noShowLimit(e))) return null;
  const plan = await showPlanOf(e);
  return { max: own ?? SHOWS[plan], plan };
}
async function openShows(email: string, x: Runs, since = ""): Promise<number> {
  const [r] = rowsIn<{ n: number }>(await x.execute(sql`select count(*)::int as n from hosted_shows where lower(trim(email)) = ${norm(email)} and archived_at = '' and new_feed_url = '' and created_at > ${since}`));
  return Number(r?.n ?? 0);
}
function sayLimit({ max, plan }: NonNullable<ShowCap>, open: number): ShowLimit {
  // The bigger plans that would give them more.
  const more = (["creator", "pro"] as const).filter((k) => SHOWS[k] > max && (plan === "growth" || (plan === "creator" && k === "pro")));
  const next = more.length === 2 ? `Scale has ${SHOWS.creator}, and Pro has ${SHOWS.pro}.` : more.length ? `${PLANS[more[0]].name} has ${SHOWS[more[0]]}.` : "Need more? Contact us.";
  return { max, open, full: open >= max, message: `Your plan includes ${some(max)}. ${next}`, button: more.length ? "plans" : "contact" };
}
export async function showLimitOf(email: string): Promise<ShowLimit | null> {
  const cap = await showCapOf(email);
  return cap && sayLimit(cap, await openShows(email, db));
}

/** Adding one is refused: the page shows showLimit's words. */
export class ShowLimitError extends Error { constructor(public limit: ShowLimit) { super(limit.message); } }
export const refusal = (l: ShowLimit) => ({ message: l.message, showLimit: { message: l.message, button: l.button } });
/** Before one more is opened, in the same transaction (work out the cap before it starts). Two at once wait for each other, so both can't be the last one. */
export async function roomForShow(email: string, cap: ShowCap, tx: Runs): Promise<void> {
  if (!cap) return;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`show-limit:${norm(email)}`}))`);
  const l = sayLimit(cap, await openShows(email, tx));
  if (l.full) throw new ShowLimitError(l);
}
/** Putting back a show they deleted: always, unless they've added another since. Nobody loses a show to the limit. */
export async function roomToPutBack(email: string, deletedAt: string, cap: ShowCap, tx: Runs): Promise<void> {
  if (await openShows(email, tx, deletedAt)) await roomForShow(email, cap, tx);
}

/** How many accounts have 1, 2, 3 or more open shows on each plan, and how many are over their number. Numbers only. */
export async function showCounts(mine: (email: string) => boolean = () => true) {
  await schemaIsReady();
  const list = rowsIn<{ email: string; n: number }>(await db.execute(sql`select lower(trim(email)) as email, count(*)::int as n from hosted_shows where archived_at = '' and new_feed_url = '' group by 1`));
  const open = await openAccounts(), blank = () => ({ one: 0, two: 0, three: 0, more: 0, over: 0 });
  const plans = { growth: blank(), creator: blank(), pro: blank() }, notLimited = blank();
  for (const { email, n } of list) {
    if (!mine(email)) continue;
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
  /** { email, shows: 5 | "unlimited" | null }: one account's own number; null goes back to its plan's. Their shows aren't touched. */
  app.post("/api/admin/show-limit", requireAdmin, async (req, res) => {
    const email = norm(String(req.body?.email ?? "")), n = req.body?.shows;
    if (n !== null && n !== "unlimited" && !(Number.isInteger(n) && n >= 1 && n <= 100)) return res.status(400).json({ message: 'shows: 1 to 100, "unlimited", or null for their plan\'s own.' });
    if (!email || !(await storage.getProfileByEmail(email))) return res.status(400).json({ message: "We don't have an account for that email." });
    await schemaIsReady();
    await storage.setSetting(OVERRIDE(email), n === null ? "" : String(n));
    const l = await showLimitOf(email);
    res.json({ unlimited: !l, max: l?.max ?? null, open: l?.open ?? null });
  });
}
