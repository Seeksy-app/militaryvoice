// Co-hosts in My Studio (Andrew, 22 Dec 2026, via PM: "we need to allow the host to add a co-host." "I mean a co-host for
// the studio." "A co-host can see all of the studio functionality.").
//
// The host makes a guest co-host from under their picture. The guest's browser then claims a key with its own room token
// and calls the host's studio routes with it (header x-cohost-key), so a co-host needs no account. A seat is that guest's
// identity in that studio: it survives a reconnect (the invite link takes the key and hands back the same identity) and
// ends when the host takes it away, removes them, makes a new invite link, or nobody uses it for 12 hours.
//
// A co-host gets everything in the studio (record, live, scenes, stage, mute and remove guests, captions, notes); the
// host keeps the account (billing, Connections and stream keys, recordings, studio settings). Mute, remove and
// backstage only ever take guest identities, so nobody can mute, remove or move the host.
//
// Who: setting cohost:mode = "off" (default: nobody) | "on" (everyone), or cohost:<owner email> = on | off for one account.

import type { Express, Request, RequestHandler } from "express";
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db, storage, schemaIsReady } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { rooms, verifyStudioToken } from "./livekit.js";
import { studioTitle } from "./hostShows.js";
import { personalStudios, type PersonalStudioRow } from "../shared/schema.js";
import { COHOST_TOUCH_MS, isGuestIdentity, liveSeats, MAX_COHOSTS, parseCohostKey, type CohostSeat } from "../shared/cohost.js";

const MODES = ["off", "on"] as const;
type Mode = (typeof MODES)[number];
const MODE_KEY = "cohost:mode";
const norm = (e: string) => e.trim().toLowerCase();
const seatsKey = (studioId: number) => `studio-cohosts:${studioId}`;
const roomOf = (s: PersonalStudioRow) => `my-${s.id}`;

export async function cohostMode(): Promise<Mode> {
  const v = ((await storage.getSetting(MODE_KEY).catch(() => "")) || "").trim().toLowerCase();
  return (MODES as readonly string[]).includes(v) ? (v as Mode) : "off";
}

/** Whether this owner's studio can have co-hosts. */
export async function cohostOnFor(ownerEmail: string): Promise<boolean> {
  const email = norm(ownerEmail);
  if (!email) return false;
  const own = ((await storage.getSetting(`cohost:${email}`).catch(() => "")) || "").trim().toLowerCase();
  if (own === "on") return true;
  if (own === "off") return false;
  return (await cohostMode()) === "on";
}

async function readSeats(studioId: number): Promise<CohostSeat[]> {
  try {
    const v = JSON.parse((await storage.getSetting(seatsKey(studioId))) || "[]");
    return Array.isArray(v) ? (v as CohostSeat[]) : [];
  } catch {
    return [];
  }
}
const writeSeats = (studioId: number, seats: CohostSeat[]) => storage.setSetting(seatsKey(studioId), JSON.stringify(seats));

/** The studio's co-hosts now, for the host's panel. */
export async function cohostsOf(studioId: number): Promise<{ identity: string; name: string }[]> {
  return liveSeats(await readSeats(studioId), Date.now()).map(({ identity, name }) => ({ identity, name }));
}

/** A seat by its key, when it's still good. */
async function seatByKey(raw: unknown): Promise<{ row: PersonalStudioRow; seat: CohostSeat } | null> {
  const k = parseCohostKey(raw);
  if (!k) return null;
  await schemaIsReady();
  const [row] = await db.select().from(personalStudios).where(eq(personalStudios.id, k.studioId)).limit(1);
  if (!row) return null;
  const nowMs = Date.now();
  const seats = await readSeats(row.id);
  const want = Buffer.from(k.key);
  const seat = liveSeats(seats, nowMs).find((s) => {
    const have = Buffer.from(s.key);
    return have.length === want.length && crypto.timingSafeEqual(have, want);
  });
  if (!seat) return null;
  if (!(await cohostOnFor(row.ownerEmail))) return null;
  if (nowMs - Date.parse(seat.used || seat.at) > COHOST_TOUCH_MS) {
    seat.used = new Date(nowMs).toISOString();
    await writeSeats(row.id, seats).catch(() => {});
  }
  return { row, seat };
}

/** The seat a reconnecting co-host's key names, in this studio only. */
export async function cohostSeatFor(studioId: number, raw: unknown): Promise<CohostSeat | null> {
  const got = await seatByKey(raw);
  return got && got.row.id === studioId ? got.seat : null;
}

type Cohost = { ownerEmail: string; studioId: number; identity: string; name: string };
const COHOST = Symbol("studioCohost");
const cohostOf = (req: Request): Cohost | null => ((req as unknown as Record<symbol, Cohost | undefined>)[COHOST] ?? null);

/** The studio's owner whose studio this request acts on: the co-host's host, or the signed-in owner. */
export function studioEmailOf(req: Request): string {
  return cohostOf(req)?.ownerEmail ?? norm(getSessionEmail(req) ?? "");
}
/** The co-host making this request, or null for the owner. */
export const studioCohostOf = cohostOf;

/**
 * For the studio routes a co-host may use: a request with x-cohost-key acts as that seat's studio (or gets 401 when the
 * seat is over); any other request needs the owner's session, as before.
 */
export function studioControl(requireHostSession: RequestHandler): RequestHandler {
  return (req, res, next) => {
    const raw = req.get("x-cohost-key");
    if (!raw) return requireHostSession(req, res, next);
    seatByKey(raw).then((got) => {
      if (!got) return res.status(401).json({ message: "You're not a co-host in this studio anymore. Ask the host to make you co-host again.", cohost: false });
      (req as unknown as Record<symbol, Cohost>)[COHOST] = { ownerEmail: norm(got.row.ownerEmail), studioId: got.row.id, identity: got.seat.identity, name: got.seat.name };
      next();
    }, next);
  };
}

/**
 * Every seat ends: the host made a new invite link. Anyone still in the room loses the co-host mark too (UI/UX, 23 Dec:
 * otherwise "Co-host" stays under their name and the host's menu still offers "Remove co-host"), the same as the
 * host's Remove co-host. Someone who already left has nothing to clear.
 */
export async function clearCohosts(studioId: number): Promise<void> {
  const seats = await readSeats(studioId);
  if (!seats.length) return;
  await writeSeats(studioId, []);
  await Promise.all(seats.map((s) => rooms().updateParticipant(`my-${studioId}`, s.identity, { attributes: { cohost: "" } }).catch(() => {})));
}

/** One seat ends (the host removed that person from the studio). */
export async function dropCohost(studioId: number, identity: string): Promise<void> {
  const seats = await readSeats(studioId);
  if (seats.some((s) => s.identity === identity)) await writeSeats(studioId, seats.filter((s) => s.identity !== identity));
}

export function registerStudioCohost(app: Express, requireHostSession: RequestHandler, requireAdmin: RequestHandler): void {
  /** The host: make a guest co-host, or take it away. {identity, on} → {cohosts}. */
  app.post("/api/host/my-studio/cohost", requireHostSession, async (req, res) => {
    const email = norm(getSessionEmail(req) ?? "");
    await schemaIsReady();
    const [row] = await db.select().from(personalStudios).where(eq(personalStudios.ownerEmail, email)).limit(1);
    if (!row) return res.status(404).json({ message: "Open your studio first." });
    if (!(await cohostOnFor(email))) return res.status(403).json({ message: "Co-hosts aren't switched on for your studio yet." });
    const identity = String(req.body?.identity ?? "");
    if (!isGuestIdentity(identity)) return res.status(400).json({ message: "Only a guest can be made co-host." });
    const on = req.body?.on === true;
    const nowMs = Date.now();
    let seats = liveSeats(await readSeats(row.id), nowMs);
    try {
      if (on) {
        const them = (await rooms().listParticipants(roomOf(row))).find((p) => p.identity === identity);
        if (!them) return res.status(404).json({ message: "They've left the studio." });
        if (!seats.some((s) => s.identity === identity)) {
          if (seats.length >= MAX_COHOSTS) return res.status(409).json({ message: `You can have up to ${MAX_COHOSTS} co-hosts. Remove one first.` });
          const at = new Date(nowMs).toISOString();
          seats = [...seats, { identity, name: (them.name || "Co-host").slice(0, 60), key: `${row.id}.${crypto.randomBytes(24).toString("base64url")}`, at, used: at }];
        }
        await writeSeats(row.id, seats);
        await rooms().updateParticipant(roomOf(row), identity, { attributes: { cohost: "1" } });
      } else {
        seats = seats.filter((s) => s.identity !== identity);
        await writeSeats(row.id, seats);
        // They may have left already: the seat is gone either way.
        await rooms().updateParticipant(roomOf(row), identity, { attributes: { cohost: "" } }).catch(() => {});
      }
    } catch {
      return res.status(502).json({ message: "The studio didn't answer. Try again in a moment." });
    }
    res.json({ cohosts: seats.map(({ identity: i, name }) => ({ identity: i, name })) });
  });

  /**
   * The co-host's own browser, once the host has made them co-host: their room token proves who they are, and the
   * answer is the key for the host's studio routes. {token} → {key, studioId, show}.
   */
  app.post("/api/my-studio/invite/:token/cohost", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const [row] = await db.select().from(personalStudios).where(eq(personalStudios.inviteToken, String(req.params.token))).limit(1);
    if (!row) return res.status(404).json({ message: "This invite link has expired. Ask the host for a new one." });
    const who = await verifyStudioToken(String(req.body?.token ?? ""));
    if (!who || who.room !== roomOf(row)) return res.status(401).json({ message: "Join the studio first." });
    const seat = liveSeats(await readSeats(row.id), Date.now()).find((s) => s.identity === who.identity);
    if (!seat || !(await cohostOnFor(row.ownerEmail))) return res.status(403).json({ message: "The host hasn't made you co-host.", cohost: false });
    // The show's name (never the host's own), for "You're co-hosting <show>".
    res.json({ key: seat.key, studioId: row.id, show: await studioTitle(row.ownerEmail, row.id, row.name).catch(() => row.name) });
  });

  /** Admin: the switch. {mode: "off" | "on"}, and/or {email, on: "on" | "off" | ""} for one owner ("" = follow the mode). */
  app.get("/api/admin/cohost", requireAdmin, async (_req, res) => {
    res.json({ mode: await cohostMode() });
  });
  app.post("/api/admin/cohost", requireAdmin, async (req, res) => {
    const mode = String(req.body?.mode ?? "");
    if (mode) {
      if (!(MODES as readonly string[]).includes(mode)) return res.status(400).json({ message: `mode is one of ${MODES.join(", ")}.` });
      await storage.setSetting(MODE_KEY, mode);
    }
    const email = norm(String(req.body?.email ?? ""));
    if (email) {
      const on = String(req.body?.on ?? "");
      if (!["on", "off", ""].includes(on)) return res.status(400).json({ message: "on is on, off or \"\"." });
      await storage.setSetting(`cohost:${email}`, on);
    }
    res.json({ mode: await cohostMode(), ...(email ? { email, on: await cohostOnFor(email) } : {}) });
  });
}
