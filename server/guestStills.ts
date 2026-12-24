// The guest's picture out of the video, on the server's side (Andrew via PM, 24 Dec 2026): which episodes still have no photo of their
// guest, the waiting list, and the picture that came back. The worker's half is agent/guestStill.ts, and who counts as the guest is
// agent/guestNames.ts. Nothing here writes on an episode or a recording: the picture is a row of its own, and server/episodePicture.ts
// shows it only after the podcaster's own picture and every photo of the guest. Pressing the episode's picture puts theirs first.
//   status: queued | running | done | none (not sure who the guest is, or no good moment) | failed | hidden (an admin took it off)
import crypto from "node:crypto";
import type { Express, RequestHandler } from "express";
import { sql, type SQL } from "drizzle-orm";
import { db, schemaIsReady, storage } from "./storage.js";
import { putRecordingObject, signedRecordingUrl } from "./recordingStorage.js";
import { lookUp, ownEpisodeArt } from "./episodePicture.js";
import { eachName } from "../agent/guestNames.js";

/** "everyone", or the studio numbers it's on for ("13, 27"). Anything else: off, nothing is looked at, and the pictures already taken aren't shown. */
const SWITCH = "guest-stills";
/** Studio numbers whose pictures are made but shown to nobody, listeners or podcaster, until the studio is in SWITCH: somebody looks at each one first (PM, 24 Dec). */
const MAKE = "guest-stills:make";
const TRIES = 3, STALE_MS = 15 * 60_000, MAX_JPG = 2_500_000, LOOK_EVERY_MS = 5 * 60_000;
/** A show never costs more than this in all (PM: ask first above $2). EACH: what one waiting is counted as. */
export const SHOW_CAP = 2, EACH = 0.03;

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  return (ready ??= (async () => {
    await schemaIsReady();
    await db.execute(sql`CREATE TABLE IF NOT EXISTS guest_stills (
      recording_id INTEGER PRIMARY KEY, watch_id INTEGER NOT NULL, show_id INTEGER NOT NULL, status TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0,
      not_before TEXT NOT NULL DEFAULT '', claim TEXT NOT NULL DEFAULT '', key TEXT NOT NULL DEFAULT '', guest TEXT NOT NULL DEFAULT '',
      cost DOUBLE PRECISION NOT NULL DEFAULT 0, result TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL)`);
    await db.execute(sql`ALTER TABLE guest_stills ENABLE ROW LEVEL SECURITY`);
  })().catch((e) => { ready = null; throw e; }));
}
const rowsIn = <T,>(r: unknown): T[] => ((r as { rows?: T[] }).rows ?? (r as T[]));
const listOf = (ids: (number | string)[]): SQL => sql.join(ids.map((i) => sql`${i}`), sql`, `);

/** The switch as it stands: true for everyone, the studio numbers, or false. */
async function switchedOn(): Promise<boolean | number[]> {
  const v = ((await storage.getSetting(SWITCH).catch(() => null)) ?? "").trim().toLowerCase();
  return v === "everyone" || idsIn(v);
}
const idsIn = (v: string): number[] | false => /^\d{1,9}(\s*,\s*\d{1,9})*$/.test(v) && v.split(",").map(Number);
const makeOnly = async (): Promise<number[]> => idsIn(((await storage.getSetting(MAKE).catch(() => null)) ?? "").trim()) || [];
const accountsOf = async (ids: number[]): Promise<string[]> => !ids.length ? [] :
  rowsIn<{ email: string }>(await db.execute(sql`select lower(trim(owner_email)) as email from personal_studios where id in (${listOf(ids)})`)).map((r) => r.email).filter(Boolean);
/** Whose pictures are shown: true for everyone, or the accounts. */
export async function accountsOn(): Promise<true | string[]> {
  const v = await switchedOn();
  return v === true || accountsOf(v || []);
}
/** Whose pictures are made: those, and the ones only being made. */
export async function accountsMade(): Promise<true | string[]> {
  const v = await switchedOn();
  return v === true || accountsOf([...(v || []), ...await makeOnly()]);
}

/** The pictures we have for these recordings, where the switch is on. Never throws: without them it's the cover, as before. */
export async function stillsOf(ids: number[]): Promise<Map<number, { key: string; name: string }>> {
  try {
    const on = ids.length ? await accountsOn() : [];
    if (on !== true && !on.length) return new Map();
    const who = on === true ? sql`true` : sql`lower(trim(r.email)) in (${listOf(on)})`;
    return new Map(rowsIn<{ id: number; key: string; guest: string }>(await db.execute(sql`select s.recording_id as id, s.key, s.guest from guest_stills s join recordings r on r.id = s.recording_id
      where s.recording_id in (${listOf(ids)}) and s.status = 'done' and s.key <> '' and ${who}`)).map((r) => [Number(r.id), { key: r.key, name: r.guest }]));
  } catch { return new Map(); }
}

type Want = { base: number; watch: number; show: number };
/** Episodes with no picture of their own and no photo of their guest, that nobody has looked at yet. Newest first. */
async function wanted(on: true | string[]): Promise<Want[]> {
  const eps = rowsIn<{ id: number; show_id: number; rec: number; art: string }>(await db.execute(sql`select e.id, e.show_id, e.recording_id as rec, e.artwork_url as art from hosted_episodes e
    join hosted_shows s on s.id = e.show_id join recordings r on r.id = e.recording_id
    where ${on === true ? sql`true` : sql`lower(trim(s.email)) in (${listOf(on)})`} and lower(trim(r.email)) = lower(trim(s.email)) and r.status = 'Ready' and r.url <> ''
    order by e.id desc limit 2000`)).filter((e) => !ownEpisodeArt({ artworkUrl: e.art ?? "" }));
  if (!eps.length) return [];
  const { open } = await lookUp(eps.map((e) => Number(e.rec)), false), out = new Map<number, Want>();
  for (const e of eps) { const o = open.get(Number(e.rec)); if (o && !out.has(o.base)) out.set(o.base, { base: o.base, watch: Number(e.rec), show: Number(e.show_id) }); }
  if (!out.size) return [];
  for (const r of rowsIn<{ id: number }>(await db.execute(sql`select recording_id as id from guest_stills where recording_id in (${listOf(Array.from(out.keys()))})`))) out.delete(Number(r.id));
  return Array.from(out.values());
}
/** Put them on the list, as far as the show's money goes. */
export async function fill(on: true | string[]): Promise<number> {
  await ensure();
  const want = await wanted(on);
  if (!want.length) return 0;
  const spent = new Map(rowsIn<{ show_id: number; usd: number }>(await db.execute(sql`select show_id, sum(case when status in ('queued', 'running') then greatest(cost, ${EACH}) else cost end) as usd from guest_stills group by show_id`)).map((r) => [Number(r.show_id), Number(r.usd)]));
  let n = 0;
  for (const w of want) {
    const had = spent.get(w.show) ?? 0;
    if (had + EACH > SHOW_CAP) { console.warn(`[guest stills] show ${w.show} is at its limit of $${SHOW_CAP}; recording ${w.base} was left`); continue; }
    spent.set(w.show, had + EACH);
    await db.execute(sql`insert into guest_stills (recording_id, watch_id, show_id, status, updated_at) values (${w.base}, ${w.watch}, ${w.show}, 'queued', ${new Date().toISOString()}) on conflict (recording_id) do nothing`);
    n++;
  }
  return n;
}

type Row = { recording_id: number; watch_id: number; show_id: number; tries: number; claim: string };
async function take(on: true | string[]): Promise<Row | null> {
  const now = new Date(), at = now.toISOString(), stale = new Date(now.getTime() - STALE_MS).toISOString(), token = crypto.randomBytes(8).toString("hex");
  // One whose worker died three times over is left alone, not tried for ever.
  await db.execute(sql`update guest_stills set status = 'failed', updated_at = ${at} where status = 'running' and updated_at < ${stale} and tries >= ${TRIES}`);
  return rowsIn<Row>(await db.execute(sql`update guest_stills set status = 'running', tries = tries + 1, claim = ${token}, updated_at = ${at}
    where recording_id = (select g.recording_id from guest_stills g join recordings r on r.id = g.recording_id
      where ((g.status = 'queued' and g.not_before <= ${at}) or (g.status = 'running' and g.updated_at < ${stale})) and g.tries < ${TRIES}
        and ${on === true ? sql`true` : sql`lower(trim(r.email)) in (${listOf(on)})`}
      order by g.recording_id desc limit 1 for update of g skip locked) returning recording_id, watch_id, show_id, tries, claim`))[0] ?? null;
}
/** Only while it's still ours. */
async function settle(id: number, claim: string, set: { status: string; cost?: number; result: Record<string, unknown>; key?: string; guest?: string; notBefore?: string }): Promise<boolean> {
  return rowsIn(await db.execute(sql`update guest_stills set status = ${set.status}, cost = cost + ${set.cost ?? 0}, result = ${JSON.stringify(set.result)}, key = ${set.key ?? ""}, guest = ${set.guest ?? ""},
    not_before = ${set.notBefore ?? ""}, updated_at = ${new Date().toISOString()} where recording_id = ${id} and claim = ${claim} and status = 'running' returning recording_id`)).length > 0;
}

/** What the worker needs, or why there's nothing to look at. */
async function workFor(row: Row): Promise<Record<string, unknown> | string> {
  // Copies are made and deleted: the one the episode has now, else the recording they came from.
  const rec = (await storage.getRecording(row.watch_id)) ?? (await storage.getRecording(row.recording_id));
  if (!rec?.url) return "the recording is gone";
  // They set a photo, or said it's a solo episode, while it waited.
  const o = (await lookUp([rec.id], false)).open.get(rec.id);
  if (!o) return "it has a photo now, or no guest";
  const url = /^https?:\/\//i.test(rec.url) ? rec.url : await signedRecordingUrl(rec.url, 3600);
  if (!url) return "the recording couldn't be opened";
  const email = rec.email.trim().toLowerCase();
  const names = rowsIn<{ name: string }>(await db.execute(sql`select author as name from hosted_shows where id = ${row.show_id} union select owner_name from hosted_shows where id = ${row.show_id}
    union select display_name from bio_pages where lower(trim(email)) = ${email} union select host_name from podcaster_profiles where lower(trim(email)) = ${email}`));
  return { recordingId: row.recording_id, claim: row.claim, url, durationSec: rec.durationSec, hosts: Array.from(new Set(names.flatMap((n) => eachName(n.name ?? "")))), guest: o.name };
}

let looked = 0;
export function registerGuestStills(app: Express, requireAgent: RequestHandler, requireAdmin: RequestHandler): void {
  const trouble = (what: string, e: unknown) => console.error(`[guest stills] ${what}:`, String((e as { cause?: Error }).cause?.message ?? (e as Error).message).slice(0, 200));
  const idOf = (v: unknown) => { const id = Number(v); return Number.isInteger(id) && id > 0 && id < 2 ** 31 ? id : 0; };
  const num = (v: unknown, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(v, hi) : 0);

  app.post("/api/agent/guest-stills/claim", requireAgent, async (_req, res) => {
    try {
      const on = await accountsMade();
      if (on !== true && !on.length) return res.json({ job: null });
      await ensure();
      if (Date.now() - looked > LOOK_EVERY_MS) { looked = Date.now(); await fill(on); }
      for (let i = 0; i < 10; i++) {
        const row = await take(on);
        if (!row) break;
        const w = await workFor(row);
        if (typeof w !== "string") return res.json({ job: w });
        await settle(row.recording_id, row.claim, { status: "none", result: { why: w } });
      }
      res.json({ job: null });
    } catch (e) { trouble("claim", e); res.status(502).json({ message: "Couldn't read the waiting list." }); }
  });

  /** { claim, jpg, at, name, ms, costUsd, asks } */
  app.post("/api/agent/guest-stills/:id/done", requireAgent, async (req, res) => {
    const id = idOf(req.params.id), b = req.body ?? {}, jpg = Buffer.from(String(b.jpg ?? ""), "base64");
    try {
      if (!id || jpg.length < 1000 || jpg.length > MAX_JPG || jpg[0] !== 0xff || jpg[1] !== 0xd8) return res.status(400).json({ message: "No picture." });
      await ensure();
      const key = `show-assets/${Date.now()}-${crypto.randomBytes(6).toString("hex")}-guest-${id}.jpg`;
      await putRecordingObject(key, jpg, "image/jpeg");
      const saved = await settle(id, String(b.claim ?? ""), { status: "done", key, guest: String(b.name ?? "").slice(0, 80), cost: num(b.costUsd, 10), result: { at: num(b.at, 1e6), ms: num(b.ms, 1e7), asks: num(b.asks, 100) } });
      res.json({ ok: true, saved });
    } catch (e) { trouble(`save ${id}`, e); res.status(502).json({ message: "Couldn't save that picture." }); }
  });

  /** final: we looked, and it's the cover. Otherwise it's tried again, three times in all. */
  app.post("/api/agent/guest-stills/:id/failed", requireAgent, async (req, res) => {
    const id = idOf(req.params.id), b = req.body ?? {}, claim = String(b.claim ?? "");
    try {
      await ensure();
      const row = rowsIn<{ tries: number }>(await db.execute(sql`select tries from guest_stills where recording_id = ${id} and claim = ${claim} and status = 'running'`))[0];
      if (!row) return res.json({ ok: true });
      const again = b.final !== true && row.tries < TRIES;
      await settle(id, claim, { status: again ? "queued" : b.final === true ? "none" : "failed", cost: num(b.costUsd, 10), result: { why: String(b.error ?? "").slice(0, 200), ms: num(b.ms, 1e7), asks: num(b.asks, 100) }, notBefore: again ? new Date(Date.now() + row.tries * 5 * 60_000).toISOString() : "" });
      res.json({ ok: true, again });
    } catch (e) { trouble(`failed ${id}`, e); res.status(502).json({ message: "Couldn't note that." }); }
  });

  /** How it's going, by show. No names and no addresses. shown: listeners can see it. ?for=2 counts studio 2 instead, before anything is switched on. */
  app.get("/api/admin/guest-stills", requireAdmin, async (req, res) => {
    try {
      const ask = req.query.for === undefined ? null : idsIn(String(req.query.for));
      if (ask === false) return res.status(400).json({ message: "Send for= as studio numbers, like 2 or 2,13." });
      const made = ask ? await accountsOf(ask) : await accountsMade(), on = await accountsOn();
      await ensure();
      const rows = rowsIn<Record<string, unknown>>(await db.execute(sql`select s.recording_id, s.watch_id, s.show_id, s.status, s.tries, s.cost, s.result, s.key <> '' as picture,
        (s.status = 'done' and s.key <> '' and ${on === true ? sql`true` : on.length ? sql`coalesce(lower(trim(r.email)) in (${listOf(on)}), false)` : sql`false`}) as shown, s.updated_at
        from guest_stills s left join recordings r on r.id = s.recording_id order by s.recording_id desc limit 500`));
      const waiting = made === true || made.length ? await wanted(made) : [], usd = (n: number) => Math.round(n * EACH * 100) / 100;
      const byShow: Record<number, { notLookedAt: number; wouldCost: number }> = {};
      for (const w of waiting) { const n = (byShow[w.show]?.notLookedAt ?? 0) + 1; byShow[w.show] = { notLookedAt: n, wouldCost: usd(n) }; }
      res.json({ on: await switchedOn(), make: await makeOnly(), ...(ask ? { for: ask } : {}), notLookedAt: waiting.length, wouldCost: usd(waiting.length), byShow, rows });
    } catch (e) { trouble("list", e); res.status(502).json({ message: "Couldn't read the list." }); }
  });
  /** One picture, for the admin to look at before (or after) listeners can. */
  app.get("/api/admin/guest-stills/:id/picture", requireAdmin, async (req, res) => {
    const id = idOf(req.params.id);
    try {
      await ensure();
      const key = rowsIn<{ key: string }>(await db.execute(sql`select key from guest_stills where recording_id = ${id}`))[0]?.key;
      const r = key ? await fetch(await signedRecordingUrl(key, 300), { signal: AbortSignal.timeout(15_000) }) : null;
      if (!r?.ok) return res.status(404).json({ message: "No picture." });
      res.setHeader("Content-Type", "image/jpeg"); res.setHeader("Cache-Control", "private, no-store");
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) { trouble(`picture ${id}`, e); res.status(502).json({ message: "Couldn't open that picture." }); }
  });
  /** { on: [13] | true | false }: which studios, everyone, or off. Off hides the pictures already made; they come back when it's on again.
   *  { make: [2] | false }: made, and shown to nobody until that studio is in on. Send either or both; one left out stays as it is. */
  app.post("/api/admin/guest-stills", requireAdmin, async (req, res) => {
    const b = (req.body ?? {}) as Record<string, unknown>, has = (k: string) => Object.hasOwn(b, k), ids = (v: unknown) => (Array.isArray(v) ? Array.from(new Set(v as unknown[])) : []);
    const list = (v: unknown) => v === false || (Array.isArray(v) && ids(v).length <= 200 && ids(v).every((n) => typeof n === "number" && idOf(n) === n));
    if (!(has("on") || has("make")) || (has("on") && b.on !== true && !list(b.on)) || (has("make") && !list(b.make))) return res.status(400).json({ message: "Send on: true, false or a list of studio numbers, or make: false or a list." });
    try {
      await schemaIsReady();
      const all = Array.from(new Set([...ids(b.on), ...ids(b.make)])) as number[];
      if (all.length) {
        const real = new Set(rowsIn<{ id: number }>(await db.execute(sql`select id from personal_studios where id in (${listOf(all)})`)).map((r) => Number(r.id))), not = all.filter((n) => !real.has(n));
        if (not.length) return res.status(400).json({ message: `No studio ${not.join(", ")}.` });
      }
      if (has("on")) await storage.setSetting(SWITCH, b.on === true ? "everyone" : ids(b.on).join(","));
      if (has("make")) await storage.setSetting(MAKE, ids(b.make).join(","));
      looked = 0;
      res.json({ on: await switchedOn(), make: await makeOnly() });
    } catch (e) { trouble("switch", e); res.status(502).json({ message: "Couldn't change the switch." }); }
  });
  /** { do: "hide" } takes a wrong one off for good; { do: "again" } looks once more. */
  app.post("/api/admin/guest-stills/:id", requireAdmin, async (req, res) => {
    const id = idOf(req.params.id), what = req.body?.do;
    if (!id || (what !== "hide" && what !== "again")) return res.status(400).json({ message: "Say hide or again." });
    try {
      await ensure();
      const n = rowsIn(await db.execute(sql`update guest_stills set status = ${what === "hide" ? "hidden" : "queued"}, tries = 0, claim = '', not_before = '', updated_at = ${new Date().toISOString()} where recording_id = ${id} returning recording_id`)).length;
      res.status(n ? 200 : 404).json({ ok: n > 0 });
    } catch (e) { trouble(`${what} ${id}`, e); res.status(502).json({ message: "Couldn't change that." }); }
  });
}
