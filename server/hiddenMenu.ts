// Menu items hidden for now (Andrew via PM, 24 Dec 2026: "for now, let's hide email, search profiles, and travel except
// for test and OCS accounts, and the admin platform"). Hidden from the menu only: the pages still open, scheduled emails
// still go out, and sign-up forms still work.
//
// Setting "hidden-menu": { items: ["fans","discovery","travel"], studios: [13], podcasters: [2] }. Missing or no items = nothing is hidden.
// Who still sees them: the owners of those studios (Studio Test), the accounts in "newsletter:only" (Marine OCS Blog), and
// admins on their own account. Search profiles also stays for brands, agencies and event planners (finding creators is why they're
// here), and for anyone paying for the Discovery Pro add-on. Under View as, the answer is the viewed account's, so an admin sees what the customer sees.
// "podcasters" comes first: the owners of those studios have the whole list hidden even if they're also an admin, so an admin
// who runs a real show has any podcaster's menu.
import type { Express, RequestHandler } from "express";
import { sql } from "drizzle-orm";
import { db, storage, schemaIsReady } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { isHouse } from "./discovery.js";

/** The keys are the dashboard menu's own (HostNav.tsx). */
export const HIDEABLE = ["fans", "discovery", "travel"] as const;
export type Hideable = (typeof HIDEABLE)[number];
type Setting = { items: Hideable[]; studios: number[]; podcasters: number[] };

const KEY = "hidden-menu";
const OCS_KEY = "newsletter:only";
const DAYS = 30;
const norm = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();
const rowsIn = <T,>(r: unknown): T[] => ((r as { rows?: T[] }).rows ?? (r as T[]));
const isStudio = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0 && n < 2 ** 31;

export function readHidden(raw: string | null | undefined): Setting {
  try {
    const v = JSON.parse(raw || "null") as { items?: unknown; studios?: unknown; podcasters?: unknown } | null;
    const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []), items = list(v?.items);
    return { items: HIDEABLE.filter((k) => items.includes(k)), studios: list(v?.studios).filter(isStudio), podcasters: list(v?.podcasters).filter(isStudio) };
  } catch { return { items: [], studios: [], podcasters: [] }; }
}

async function ownersOf(studios: number[]): Promise<string[]> {
  if (!studios.length) return [];
  return rowsIn<{ email: string }>(await db.execute(sql`select lower(trim(owner_email)) as email from personal_studios where id in (${sql.join(studios.map((n) => sql`${n}`), sql`, `)})`)).map((r) => r.email);
}

/** The accounts that still see everything, admins aside. */
async function keepers(s: Setting): Promise<string[]> {
  let ocs: string[] = [];
  try {
    const v = JSON.parse((await storage.getSetting(OCS_KEY)) || "[]") as { email?: string }[];
    if (Array.isArray(v)) ocs = v.map((a) => norm(a?.email)).filter(Boolean);
  } catch { /* the list isn't readable: nobody from it */ }
  const owners = await ownersOf(s.studios);
  return Array.from(new Set([...ocs, ...owners]));
}

/** Search profiles stays for them: a brand, agency or event planner, or somebody paying for Discovery Pro on its own. */
async function keepsSearch(e: string): Promise<boolean> {
  if (await isHouse(e)) return true;
  const a = await storage.getAddon(e, "discovery");
  return !!a?.subscriptionId && ["active", "trialing", "past_due"].includes(a.status);
}

/** What's hidden for this account. Somebody signed out gets the whole list. */
export async function hiddenFor(email: string | null | undefined): Promise<Hideable[]> {
  const s = readHidden(await storage.getSetting(KEY)), e = norm(email);
  if (!s.items.length || !e || (await ownersOf(s.podcasters)).includes(e)) return s.items;
  if ((await keepers(s)).includes(e) || (await storage.isAdminEmail(e))) return [];
  return s.items.includes("discovery") && (await keepsSearch(e)) ? s.items.filter((k) => k !== "discovery") : s.items;
}

// ---- what Alex and the guides are told ----
const NAMES: Record<Hideable, string> = {
  fans: "Email (Audience → Email, also called Email your fans: writing an email to the people who signed up on their page)",
  discovery: "Search profiles (Audience → Search profiles, once called Discovery) and the Discovery Pro add-on",
  travel: "Travel (Events & travel → Travel: flights, hotels and military rates)",
};
const ALSO: Record<Hideable, string> = {
  fans: "The Stay in touch sign-up block still works and still collects sign-ups, and an email they already scheduled still goes out. If they want to change or stop a scheduled email, treat it as something you can't do and hand it to the team.",
  discovery: "Find guests (under Guests) and Creator directory are still there.",
  travel: "",
};
/** The help articles about a hidden page: never offered as "Read the full guide". */
const ARTICLES: Partial<Record<Hideable, string>> = { fans: "email-your-fans" };
export const hiddenArticles = (items: readonly Hideable[]): string[] => items.map((k) => ARTICLES[k]).filter((x): x is string => !!x);

export const SEES_ALL = "This account has every menu item, the hidden ones too.";
export const SEES_SEARCH = "This account still has Search profiles (Audience → Search profiles) in its menu.";
/** What Ask Alex should treat as hidden, from the account facts it was given. No facts: the whole list. */
export async function hiddenByFacts(account?: string): Promise<Hideable[]> {
  if (account?.includes(SEES_ALL)) return [];
  const items = await hiddenFor(null).catch(() => [] as Hideable[]);
  return account?.includes(SEES_SEARCH) ? items.filter((k) => k !== "discovery") : items;
}
export function hiddenNote(items: readonly Hideable[]): string {
  if (!items.length) return "";
  return `NOT IN THE MENU RIGHT NOW. This overrides everything else you were told about these pages:
${items.map((k) => `- ${NAMES[k]}.${ALSO[k] ? ` ${ALSO[k]}` : ""}`).join("\n")}
Never bring these up, never give steps for them, never send anyone to them, and leave them out of any list of what we offer or what a plan includes. Asked about one, say in one short sentence that it isn't available right now, and help with the rest of what they asked. Never say when it will be back or why. The only exception: facts about their own account that say "${SEES_ALL}"`;
}
/** The note for one person, or "". Never fails an answer. */
export async function hiddenNoteFor(email?: string | null): Promise<string> {
  try { return hiddenNote(await hiddenFor(email)); } catch (e) { console.warn("hidden menu:", (e as Error).message); return ""; }
}
/** For the account facts: a line only when something is hidden and this account still sees it, or some of it. */
export async function seesHidden(email: string): Promise<string> {
  try {
    const all = readHidden(await storage.getSetting(KEY)).items, off = all.length ? await hiddenFor(email) : [];
    return !all.length ? "" : !off.length ? SEES_ALL : all.includes("discovery") && !off.includes("discovery") ? SEES_SEARCH : "";
  } catch { return ""; }
}

// ---- the numbers, never a name ----
/** Who'd notice. Studio Test, OCS and admins (but not the "podcasters") are left out of every count. */
async function counts(s: Setting) {
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const out = await keepers({ ...s, studios: s.studios.length ? s.studios : [13] });
  const admins = new Map<string, boolean>((await ownersOf(s.podcasters)).map((e) => [e, false]));
  const real = async (list: string[]) => {
    const left: string[] = [];
    for (const e of Array.from(new Set(list.map(norm).filter(Boolean)))) {
      if (!admins.has(e)) admins.set(e, out.includes(e) || e === "visitor" || e.startsWith("admin:") || (await storage.isAdminEmail(e)));
      if (!admins.get(e)) left.push(e);
    }
    return left;
  };
  const emails = async (q: ReturnType<typeof sql>) => real(rowsIn<{ email: string }>(await db.execute(q)).map((r) => r.email));
  const paying = await emails(sql`select email from addon_subscriptions where addon = 'discovery' and subscription_id <> '' and status in ('active', 'trialing', 'past_due')`);
  const onPlan = await emails(sql`select email from postify_subscriptions where status in ('active', 'trialing', 'past_due', 'comped')`);
  return {
    discoveryPro: {
      paying: paying.length,
      payingWithNoPlan: paying.filter((e) => !onPlan.includes(e)).length,
      given: (await emails(sql`select email from addon_subscriptions where addon = 'discovery' and status = 'comped'`)).length,
    },
    emailsScheduled: (await emails(sql`select owner_email as email from creator_campaigns where status in ('scheduled', 'sending')`)).length,
    usedInLast30Days: {
      fans: (await emails(sql`select owner_email as email from creator_campaigns where created_at >= ${since} or updated_at >= ${since} or sent_at >= ${since}`)).length,
      fansSent: (await emails(sql`select owner_email as email from creator_campaigns where sent_at >= ${since}`)).length,
      discovery: (await emails(sql`select who as email from discovery_searches where kind = 'creators' and created_at >= ${since}`)).length,
      travel: (await emails(sql`select owner_email as email from travel_searches where created_at >= ${since} union select owner_email from travel_calls where created_at >= ${since}`)).length,
    },
    /** Brands, agencies and event planners: Search profiles is what they came for. */
    brandAccounts: (await emails(sql`select email from discovery_members where role in ('brand', 'agency', 'event')`)).length,
  };
}

export function registerHiddenMenu(app: Express, requireHostSession: RequestHandler, requireAdmin: RequestHandler): void {
  /** The menu keys to leave out for this account. */
  app.get("/api/host/hidden-menu", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try { res.json({ hidden: await hiddenFor(getSessionEmail(req)) }); }
    // An error, not an empty list: the page keeps the last answer it had.
    catch (e) { console.error("hidden menu:", (e as Error).message); res.status(503).json({ message: "Couldn't check the menu just now." }); }
  });

  /** The switch and the counts: numbers only. */
  app.get("/api/admin/hidden-menu", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const s = readHidden(await storage.getSetting(KEY));
    res.json({ ...s, canHide: HIDEABLE, stillSeeIt: (await keepers(s)).length, counts: await counts(s) });
  });
  /** { items, studios }: both whole lists, every time. { items: [], studios: [13] } shows everything again. Nothing else changes.
   *  podcasters: a whole list too, but left out it stays as it was. */
  app.post("/api/admin/hidden-menu", requireAdmin, async (req, res) => {
    const { items, studios, podcasters } = (req.body ?? {}) as { items?: unknown; studios?: unknown; podcasters?: unknown };
    if (!Array.isArray(items) || !items.every((k) => (HIDEABLE as readonly unknown[]).includes(k))) return res.status(400).json({ message: `items: a list from ${HIDEABLE.join(", ")}.` });
    if (!Array.isArray(studios) || !studios.every(isStudio) || studios.length > 20) return res.status(400).json({ message: "studios: a list of studio numbers, up to 20." });
    if (podcasters !== undefined && (!Array.isArray(podcasters) || !podcasters.every(isStudio) || podcasters.length > 20)) return res.status(400).json({ message: "podcasters: a list of studio numbers, up to 20." });
    await schemaIsReady();
    const keep = Array.from(new Set(studios as number[])), hide = Array.from(new Set((podcasters as number[] | undefined) ?? readHidden(await storage.getSetting(KEY)).podcasters));
    if (keep.some((n) => hide.includes(n))) return res.status(400).json({ message: "A studio can't be in both lists." });
    const want = [...keep, ...hide];
    const found = want.length ? rowsIn(await db.execute(sql`select id from personal_studios where id in (${sql.join(want.map((n) => sql`${n}`), sql`, `)})`)).length : 0;
    if (found !== want.length) return res.status(400).json({ message: "One of those studios doesn't exist." });
    const next = readHidden(JSON.stringify({ items, studios: keep, podcasters: hide }));
    await storage.setSetting(KEY, JSON.stringify(next));
    res.json({ ...next, stillSeeIt: (await keepers(next)).length });
  });
}
