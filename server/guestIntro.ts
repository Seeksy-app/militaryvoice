// "Write my introduction" (Andrew via PM, 24 Dec 2026: "We should have an AI option to build the teleprompter: build introduction
// for teleprompter… you should be able to pick from this guest brief"). A short spoken introduction from what the guest told us,
// the guest brief and the show's name, and nothing else (introWords.ts checks it). The studio's teleprompter and Guests both use
// these calls.
//   GET  /api/host/guest-briefs                      every guest with a brief or answers, soonest first, for the teleprompter's scripts menu
//   GET  /api/host/guest-intro?invite=&booking=      { on, text, updatedAt }   text "" = none written yet
//   POST /api/host/guest-intro { inviteId, bookingId }         writes one, over the last one
//   PUT  /api/host/guest-intro { inviteId, bookingId, text }   the host's own words; "" takes it away
//   GET, POST /api/admin/guest-intros { on }         the switch, and what it has cost
// A guest is an invitation, a booking, or both. It's the host's alone, like the brief: never a co-host's, never the guest's, never
// public. It goes when the invitation is deleted.
import type { Express, Request, RequestHandler } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { sql } from "drizzle-orm";
import { db, schemaIsReady, storage } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { studioControl, studioCohostOf } from "./studioCohost.js";
import { enough, introAsk, INTRO_SYSTEM, LEAST, madeUp, MOST, tidy, wordCount, type GuestFacts } from "./introWords.js";
import type { BriefView } from "../shared/guestBrief.js";

type Row = Record<string, unknown>;
const rows = (r: unknown) => ((r as { rows?: Row[] }).rows ?? (r as Row[]));
const str = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
const num = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : 0; };
const now = () => new Date().toISOString();

export const INTROS_A_DAY = 10;
const MODEL = "claude-sonnet-5-6";
/** Sonnet 5.6, $2 and $10 a million tokens in and out: in millionths of a dollar a token. */
const IN = 2, OUT = 10;
/** The most one account can cost us in a day, in millionths of a dollar: 50 cents, tries that didn't come out included. */
const DAY_MICRO = 500_000;
const SWITCH = "guest-intro:on";

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  return (ready ??= (async () => {
    await schemaIsReady();
    // who: "i:12" an invitation, "b:5" a booking that has none.
    await db.execute(sql`CREATE TABLE IF NOT EXISTS guest_intros (
      owner_email TEXT NOT NULL, who TEXT NOT NULL, text TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_email, who))`);
    await db.execute(sql`ALTER TABLE guest_intros ENABLE ROW LEVEL SECURITY`);
    await db.execute(sql`CREATE TABLE IF NOT EXISTS guest_intro_days (
      owner_email TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, micro_usd INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (owner_email, day))`);
    await db.execute(sql`ALTER TABLE guest_intro_days ENABLE ROW LEVEL SECURITY`);
  })().catch((e) => { ready = null; throw e; }));
}

/** "on", account numbers ("13") so ours can try it first, or anything else for off. Admins always have it. */
const state = async (): Promise<boolean | number[]> => { const v = ((await storage.getSetting(SWITCH)) ?? "").trim(); return v === "on" || (/^\d+(,\d+)*$/.test(v) ? v.split(",").map(Number) : false); };
async function introOn(email: string): Promise<boolean> {
  if (!email || !process.env.ANTHROPIC_API_KEY) return false;
  const v = await state();
  if (v === true || (await storage.isAdminEmail(email))) return true;
  return Array.isArray(v) && rows(await db.execute(sql`select id from personal_studios where lower(owner_email)=${email}`)).some((r) => v.includes(Number(r.id)));
}

type Guest = { who: string; invite: Row | null; booking: Row | null; name: string; email: string };
/** The guest these ids mean, only ever this host's own. */
async function guestOf(owner: string, inviteId: number, bookingId: number): Promise<Guest | { status: number; message: string }> {
  const gone = { status: 404, message: "We can't find that guest any more." };
  if (!inviteId && !bookingId) return { status: 400, message: "Pick a guest first." };
  const booking = bookingId ? rows(await db.execute(sql`select id, guest_name, guest_email, invite_id, note from bookings where id=${bookingId} and lower(host_email)=${owner}`))[0] ?? null : null;
  if (bookingId && !booking) return gone;
  const from = Number(booking?.invite_id ?? 0), want = inviteId || from;
  let invite = want ? rows(await db.execute(sql`select id, guest_name, guest_email, answers, status, brief_id, show_id from guest_invites where id=${want} and owner_email=${owner}`))[0] ?? null : null;
  if (inviteId && !invite) return gone;
  const mail = (r: Row | null) => str(r?.guest_email, 200).toLowerCase();
  if (inviteId && booking && from !== inviteId && (!mail(invite) || mail(invite) !== mail(booking))) return { status: 400, message: "Those are two different guests. Open the one you want and try again." };
  return { who: invite ? `i:${invite.id}` : `b:${booking!.id}`, invite, booking, name: str(invite?.guest_name, 120) || str(booking?.guest_name, 120), email: mail(invite) || mail(booking) };
}

export type IntroDeps = { ensureBriefs: () => Promise<void>; view: (r: Row) => BriefView; showContext: (owner: string, showId: number) => Promise<{ title: string; about: string }> };

/** The words of a brief: the host's own when they wrote some, else what was looked up. */
function briefWords(b: BriefView | null): string {
  if (!b || b.status !== "done") return "";
  if (b.notes.trim()) return b.notes.trim().slice(0, 4000);
  const r = b.result;
  if (!r || r.confidence === "low") return "";
  return [r.summary, r.role && `Role: ${r.role}`, r.service && `Service: ${r.service}`, r.podcasts.length && `Podcasts they've been on: ${r.podcasts.map((p) => `${p.show} (${p.episode})`).join("; ")}`].filter(Boolean).join("\n");
}

async function factsOf(owner: string, g: Guest, deps: IntroDeps): Promise<GuestFacts> {
  const id = Number(g.invite?.brief_id ?? 0);
  const b = rows(id ? await db.execute(sql`select * from guest_briefs where id=${id} and owner_email=${owner}`) : g.email ? await db.execute(sql`select * from guest_briefs where owner_email=${owner} and guest_email=${g.email} and status='done' order by id desc limit 1`) : [])[0] ?? null;
  let a: Record<string, unknown> = {};
  try { a = g.invite?.status === "answered" ? (JSON.parse(String(g.invite.answers || "{}")) as Record<string, unknown>) : {}; } catch { a = {}; }
  const custom = (Array.isArray(a.custom) ? a.custom : []) as { q?: unknown; a?: unknown }[];
  const show = await deps.showContext(owner, Number(g.invite?.show_id ?? 0) || Number(b?.show_id ?? 0));
  return {
    name: str(a.name, 120) || g.name, show: show.title, title: str(a.title, 120), bio: str(a.bio, 1500), topics: str(a.topics, 1200) || (g.invite ? "" : str(g.booking?.note, 600)), avoid: str(a.avoid, 600),
    answers: custom.map((x) => ({ q: str(x?.q, 300), a: str(x?.a, 1500) })).filter((x) => x.a).slice(0, 10), brief: briefWords(b ? deps.view(b) : null),
  };
}

/** Asks Claude, and once more when something in it isn't in the facts. Throws when there still isn't one we'd stand behind. */
async function write(f: GuestFacts, spent: (microUsd: number) => void): Promise<string> {
  const client = new Anthropic({ timeout: 30_000, maxRetries: 1 });
  let wrong: string[] = [];
  for (let go = 0; go < 2; go++) {
    const out = await client.messages.create({
      model: MODEL, max_tokens: 3000, system: INTRO_SYSTEM, messages: [{ role: "user", content: introAsk(f, wrong) }],
      output_config: { effort: "low", format: { type: "json_schema", schema: { type: "object", properties: { introduction: { type: "string" } }, required: ["introduction"], additionalProperties: false } } },
    } as unknown as Anthropic.MessageCreateParamsNonStreaming);
    spent((out.usage?.input_tokens ?? 0) * IN + (out.usage?.output_tokens ?? 0) * OUT);
    if (out.stop_reason !== "end_turn") continue;
    let text = "";
    try { text = tidy(String((JSON.parse(out.content.map((c) => (c.type === "text" ? c.text : "")).join("")) as { introduction?: unknown }).introduction ?? "")); } catch { continue; }
    wrong = madeUp(text, f);
    const n = wordCount(text), few = wordCount([f.title, f.bio, f.topics, f.brief, ...f.answers.map((x) => x.a)].join(" ")) < 60;
    if (!wrong.length && n <= MOST && n >= (few ? 25 : LEAST)) return text;
  }
  throw new Error(wrong.length ? "said something we don't know" : "wrong length, or cut short");
}

const dayOf = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const writing = new Set<string>();

/** The introduction goes with its invitation. */
export async function deleteIntroOf(owner: string, inviteId: number): Promise<void> {
  if (!inviteId) return;
  await ensure();
  await db.execute(sql`delete from guest_intros where owner_email=${owner} and who=${`i:${inviteId}`}`);
}

export function registerGuestIntro(app: Express, requireHostSession: RequestHandler, requireAdmin: RequestHandler, deps: IntroDeps) {
  const mine = (req: Request) => (getSessionEmail(req) ?? "").trim().toLowerCase();
  const kept = async (owner: string, who: string) => { const r = rows(await db.execute(sql`select text, updated_at from guest_intros where owner_email=${owner} and who=${who}`))[0]; return { on: true, text: String(r?.text ?? ""), updatedAt: String(r?.updated_at ?? "") }; };
  const keep = async (owner: string, who: string, text: string) => { const at = now(); await db.execute(sql`insert into guest_intros (owner_email, who, text, updated_at) values (${owner}, ${who}, ${text}, ${at}) on conflict (owner_email, who) do update set text=${text}, updated_at=${at}`); };
  /** Their own guest, with the switch on; else it has answered. */
  const start = async (req: Request, res: Parameters<RequestHandler>[1], invite: unknown, booking: unknown): Promise<{ owner: string; g: Guest } | null> => {
    res.setHeader("Cache-Control", "no-store");
    await deps.ensureBriefs(); await ensure();
    const owner = mine(req);
    if (!(await introOn(owner))) { if (req.method === "GET") res.json({ on: false, text: "", updatedAt: "" }); else res.status(503).json({ message: "Writing introductions isn't switched on yet." }); return null; }
    const g = await guestOf(owner, num(invite), num(booking));
    if ("status" in g) { res.status(g.status).json({ message: g.message }); return null; }
    return { owner, g };
  };

  app.get("/api/host/guest-intro", requireHostSession, async (req, res) => {
    const s = await start(req, res, req.query.invite, req.query.booking);
    if (s) res.json(await kept(s.owner, s.g.who));
  });

  app.post("/api/host/guest-intro", requireHostSession, async (req, res) => {
    const s = await start(req, res, req.body?.inviteId, req.body?.bookingId);
    if (!s) return;
    const { owner, g } = s, busy = `${owner} ${g.who}`, day = dayOf();
    const facts = await factsOf(owner, g, deps);
    if (!enough(facts)) return res.status(400).json({ message: "We don't know enough about this guest yet. Look them up for a guest brief, or wait for their answers." });
    if (writing.has(busy)) return res.status(409).json({ message: "We're writing this one now. Give it a few seconds." });
    const took = rows(await db.execute(sql`insert into guest_intro_days (owner_email, day, n) values (${owner}, ${day}, 1) on conflict (owner_email, day) do update set n=guest_intro_days.n+1 where guest_intro_days.n < ${INTROS_A_DAY} and guest_intro_days.micro_usd < ${DAY_MICRO} returning n, micro_usd`))[0];
    if (!took) return res.status(429).json({ limit: true, message: "That's all the introductions for today. You can write more tomorrow." });
    writing.add(busy);
    let micro = 0, text = "";
    try { text = await write(facts, (m) => { micro += m; }); } catch (e) { console.error("[guest-intro]", str((e as Error).message, 160)); } finally { writing.delete(busy); }
    // One that didn't come out doesn't count against them, but what it cost us does.
    await db.execute(sql`update guest_intro_days set micro_usd=micro_usd+${micro}, n=greatest(0, n-${text ? 0 : 1}) where owner_email=${owner} and day=${day}`);
    if (!text) return res.status(502).json({ message: "We couldn't write it this time. Try again in a moment." });
    await keep(owner, g.who, text);
    res.json(await kept(owner, g.who));
  });

  app.put("/api/host/guest-intro", requireHostSession, async (req, res) => {
    if (typeof req.body?.text !== "string") return res.status(400).json({ message: "Those words didn't come through. Try again." });
    const s = await start(req, res, req.body?.inviteId, req.body?.bookingId);
    if (!s) return;
    const text = tidy(req.body.text).slice(0, 4000);
    if (text) await keep(s.owner, s.g.who, text); else await db.execute(sql`delete from guest_intros where owner_email=${s.owner} and who=${s.g.who}`);
    res.json(await kept(s.owner, s.g.who));
  });

  /**
   * The teleprompter's "Guest briefs": coming guests first, soonest at the top, then the ones before, newest first. brief is null for a
   * guest who only sent answers: there's enough for an introduction. In somebody
   * else's studio (a co-host) there are none: a brief is its host's alone, and the co-host's own don't belong there.
   */
  app.get("/api/host/guest-briefs", studioControl(requireHostSession), async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (studioCohostOf(req)) return res.json({ intro: false, guests: [] });
    await deps.ensureBriefs(); await ensure();
    const owner = mine(req), intro = await introOn(owner);
    const invites = rows(await db.execute(sql`select b.*, i.id as invite_id, i.guest_name as invited, i.when_iso, x.text as intro from guest_invites i left join guest_briefs b on b.id=i.brief_id and b.owner_email=i.owner_email and b.status='done' left join guest_intros x on x.owner_email=i.owner_email and x.who='i:' || i.id where i.owner_email=${owner} and (b.id is not null or i.status='answered') order by i.id desc limit 200`));
    // Booked a time without an invitation: the brief is the last one looked up for that address.
    const booked = rows(await db.execute(sql`select distinct on (k.id) b.*, k.id as booking_id, k.guest_name as invited, k.start as when_iso, x.text as intro from bookings k join guest_briefs b on b.owner_email=${owner} and b.guest_email=lower(k.guest_email) and b.guest_email<>'' left join guest_intros x on x.owner_email=${owner} and x.who='b:' || k.id where lower(k.host_email)=${owner} and k.status='booked' and k.invite_id=0 and b.status='done' order by k.id desc, b.id desc limit 200`));
    // An hour's grace: the guest who's on now is still the next one.
    const from = Date.now() - 3600_000, at = (r: Row) => Date.parse(String(r.when_iso ?? "")) || 0;
    const all = [...invites, ...booked].map((r) => ({ t: at(r), inviteId: Number(r.invite_id ?? 0) || null, bookingId: Number(r.booking_id ?? 0) || null, name: str(r.invited, 120) || str(r.guest_name, 120), whenIso: at(r) ? String(r.when_iso) : "", brief: r.id ? deps.view(r) : null, intro: intro ? String(r.intro ?? "") : "" }));
    const coming = all.filter((g) => g.t >= from).sort((a, b) => a.t - b.t), before = all.filter((g) => g.t < from).sort((a, b) => b.t - a.t);
    res.json({ intro, guests: [...coming, ...before].slice(0, 100).map(({ t: _t, ...g }) => g) });
  });

  const usage = async () => {
    const month = dayOf().slice(0, 7), r = rows(await db.execute(sql`select coalesce(sum(n),0)::int n, coalesce(sum(micro_usd),0)::bigint micro from guest_intro_days where day like ${`${month}-%`}`))[0], n = Number(r?.n ?? 0), usd = Number(r?.micro ?? 0) / 1e6;
    return { on: await state(), month, introductions: n, usd: Math.round(usd * 1e4) / 1e4, perIntroUsd: n ? Math.round((usd / n) * 1e4) / 1e4 : null, aDay: INTROS_A_DAY };
  };
  app.get("/api/admin/guest-intros", requireAdmin, async (_req, res) => { await ensure(); res.json(await usage()); });
  /** { on: true | false | [13] }: account numbers let ours try it first. */
  app.post("/api/admin/guest-intros", requireAdmin, async (req, res) => {
    const on = req.body?.on, some = Array.isArray(on) && on.length > 0 && on.length <= 50 && on.every((x) => typeof x === "number" && num(x) > 0);
    if (typeof on !== "boolean" && !some) return res.status(400).json({ message: "Send on: true, false, or a list of account numbers." });
    await ensure();
    await storage.setSetting(SWITCH, some ? (on as number[]).join(",") : on ? "on" : "off");
    res.json(await usage());
  });
}
