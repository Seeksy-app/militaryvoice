// MilitaryVoices Radio: a live channel, Monday to Friday,
// 7 am to 10 pm Eastern, in 30- or 60-minute segments. A beta week, free.
//
// Each day is an ordinary event underneath (site_settings "dx:events" lists
// their ids), so the studio, run of show, reminders, Admin → Podcasters and
// the confirmation email with its calendar buttons all work as they did for
// the Marathon. What's its own is the way in: /radio/book, one page,
// pick a time and book it there, signed in with an emailed code. An hour is
// one booking holding two slots (signups.slot_span = 2).
import type { Express, RequestHandler } from "express";
import { eq, like } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { insertSignupSchema, signups, siteSettings, type EventRow, type SignupRow } from "../shared/schema.js";
import { vodStatus } from "./radioVod.js";

type Deps = {
  requireHostSession: RequestHandler;
  upload: { single: (field: string) => RequestHandler };
  savePhoto: (buf: Buffer) => Promise<{ url: string; originalUrl: string }>;
  sendConfirmation: (signup: SignupRow, event: EventRow, origin: string) => Promise<boolean>;
  notifyOrganiser: (signup: SignupRow, event: EventRow, origin: string, taken: number, total: number) => Promise<void>;
  calendarFor: (signup: SignupRow, event: EventRow, origin: string) => unknown;
};

export async function dxEventIds(): Promise<number[]> {
  try { return (JSON.parse((await storage.getSetting("dx:events")) ?? "[]") as number[]).filter(Number.isInteger); } catch { return []; }
}

/**
 * The Radio off switch (Andrew, 14 Dec 2026: "Turn off the radio for now"): site_settings "dx:off" is "1" while Radio is
 * off, anything else is on. Flipped only by POST /api/admin/radio/off (dxBroadcast.ts). While off nothing goes on air or
 * records, the pages say OFF_LINE, no booking is taken and no reminder goes out. Bookings and past recordings stay as
 * they are, and nobody is told. Every check reads the setting, so a flip counts within the same minute.
 */
export async function radioOff(): Promise<boolean> {
  return (await storage.getSetting("dx:off")) === "1";
}
export const OFF_LINE = "MilitaryVoices Radio is taking a break.";

/** While Radio is off every booth route refuses, admins and guest links included. Registered before any of them (routes.ts). */
export function registerRadioGate(app: Express): void {
  app.use("/api/booth", async (req, res, next) => {
    if (!(await radioOff())) return next();
    res.setHeader("Cache-Control", "no-store");
    // The program page asks these while it's open: nothing to play, rather than an error.
    if (req.path === "/program") return res.json({ off: true, eventId: 0, day: "", startAtUtc: "", endAtUtc: "", fillerUrl: "", voice: null, dayIndex: 0, replays: [], bookings: [] });
    if (/^\/\d+\/clip-state$/.test(req.path)) return res.json({ off: true, clip: null });
    res.status(409).json({ off: true, message: OFF_LINE });
  });
}

const active = (s: SignupRow) => s.status !== "cancelled";
/** Every slot index a booking holds. */
const held = (s: SignupRow) => Array.from({ length: Math.max(1, s.slotSpan || 1) }, (_, k) => s.slotIndex + k);
const slotsIn = (ev: EventRow) => Math.floor((ev.durationHours * 60) / ev.slotMinutes);
const slotStartMs = (ev: EventRow, i: number) => Date.parse(ev.startAtUtc) + i * ev.slotMinutes * 60_000;

export function registerDigitalExperience(app: Express, d: Deps): void {
  /** The week: each day's slots, open or whose. Public; no contact details. */
  app.get("/api/dx", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    // ?upcoming=1: only days not over yet, for /radio/book (1 Dec: a new week sits behind the old ones). Admin and
    // /events read every day, past weeks included, so the default stays the whole list.
    const upcoming = req.query.upcoming === "1";
    const off = await radioOff();
    if (off && upcoming) return res.json({ off: true, days: [] });
    const days = [];
    for (const id of await dxEventIds()) {
      const ev = await storage.getEventById(id);
      if (!ev) continue;
      if (upcoming && slotStartMs(ev, slotsIn(ev)) <= Date.now()) continue;
      const list = (await storage.listSignups(ev.id)).filter(active);
      const owner = new Map<number, { id: number; show: string; host: string; photo: string; first: boolean; span: number }>();
      for (const s of list) held(s).forEach((i, k) => owner.set(i, { id: s.id, show: s.podcastName, host: s.hostName, photo: s.photoUrl, first: k === 0, span: s.slotSpan || 1 }));
      days.push({
        eventId: ev.id,
        name: ev.name,
        startAtUtc: ev.startAtUtc,
        slotMinutes: ev.slotMinutes,
        onAirMinutes: ev.onAirMinutes,
        bufferMinutes: ev.bufferMinutes,
        closed: ev.closed || off,
        slots: Array.from({ length: slotsIn(ev) }, (_, i) => {
          const o = owner.get(i);
          return { index: i, startAtUtc: new Date(slotStartMs(ev, i)).toISOString(), past: slotStartMs(ev, i) <= Date.now(), taken: o ?? null };
        }),
      });
    }
    res.json({ ...(off ? { off: true } : {}), days });
  });

  /** What this person already has, to show on the page and in their account. */
  app.get("/api/dx/mine", d.requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const email = String((req as any).hostEmail).trim().toLowerCase();
    const profile = await storage.getProfileByEmail(email);
    const origin = `${req.protocol}://${req.get("host")}`;
    const bookings = [];
    for (const id of await dxEventIds()) {
      const ev = await storage.getEventById(id);
      if (!ev) continue;
      for (const s of (await storage.listSignups(ev.id)).filter((x) => active(x) && x.email.trim().toLowerCase() === email)) {
        bookings.push({ id: s.id, eventId: ev.id, day: ev.name, slotIndex: s.slotIndex, span: s.slotSpan || 1, show: s.podcastName, host: s.hostName, photo: s.photoUrl, about: s.notes, startAtUtc: new Date(slotStartMs(ev, s.slotIndex)).toISOString(), endAtUtc: new Date(slotStartMs(ev, s.slotIndex + (s.slotSpan || 1))).toISOString(), calendar: d.calendarFor(s, ev, origin), vod: await vodStatus(ev, s) });
      }
    }
    const lastShow = profile?.podcastName || "";
    res.json({ ...((await radioOff()) ? { off: true } : {}), email, profile: profile ? { hostName: profile.hostName, phone: profile.phone, photoUrl: profile.photoUrl, podcastName: lastShow, link: profile.rssUrl || profile.youtubeUrl || "" } : null, bookings });
  });

  /** Fine-tune a booking from their account: what they'll do, and the show's name. */
  app.patch("/api/dx/booking/:id", d.requireHostSession, async (req, res) => {
    const email = String((req as any).hostEmail).trim().toLowerCase();
    const s = await storage.getSignupById(Number(req.params.id));
    if (!s || s.status === "cancelled" || !(await dxEventIds()).includes(s.eventId) || s.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "That booking isn't yours." });
    const about = typeof req.body?.about === "string" ? req.body.about.trim().slice(0, 600) : undefined;
    const show = typeof req.body?.show === "string" ? req.body.show.trim().slice(0, 120) : undefined;
    if (about === "") return res.status(400).json({ message: "Add what you'll do: your topic or episode title." });
    if (show === "") return res.status(400).json({ message: "Add the name of your show or segment." });
    if (about !== undefined) await db.update(signups).set({ notes: about }).where(eq(signups.id, s.id));
    if (show !== undefined) await storage.setSignupPodcastName(s.id, show);
    res.json({ ok: true });
  });

  /**
   * Book a time. Signed in (an emailed code), so it lands in their account.
   * Multipart: the fields, and a photo when they don't have one on file yet.
   */
  app.post("/api/dx/book", d.requireHostSession, async (_req, res, next) => {
    if (await radioOff()) return res.status(409).json({ off: true, message: OFF_LINE });
    next();
  }, (req, res, next) => {
    d.upload.single("photo")(req, res, (err?: unknown) => (err ? res.status(400).json({ message: (err as Error).message || "Couldn't take that photo." }) : next()));
  }, async (req, res) => {
    const email = String((req as any).hostEmail).trim().toLowerCase();
    const b = req.body as Record<string, string>;
    const eventId = Number(b.eventId);
    const slotIndex = Number(b.slotIndex);
    const span = Number(b.span) === 2 ? 2 : 1;
    const hostName = String(b.hostName ?? "").trim().slice(0, 120);
    const showName = String(b.showName ?? "").trim().slice(0, 120);
    const phone = String(b.phone ?? "").trim().slice(0, 40);
    const link = String(b.link ?? "").trim().slice(0, 500);
    const about = String(b.about ?? "").trim().slice(0, 600);
    // Live, or a recorded episode they upload in the booth afterwards (1 Dec). Anything else is live, as before.
    const showFormat = b.format === "recorded" ? "prerecorded" : "live";
    if (!(await dxEventIds()).includes(eventId)) return res.status(404).json({ message: "That day isn't part of MilitaryVoices Radio." });
    const ev = await storage.getEventById(eventId);
    if (!ev) return res.status(404).json({ message: "That day isn't part of MilitaryVoices Radio." });
    if (!hostName) return res.status(400).json({ message: "Add your name." });
    if (!showName) return res.status(400).json({ message: "Add the name of your show or segment." });
    if (!about) return res.status(400).json({ message: "Add what you'll do: your topic or episode title." });
    if (link && !/^https?:\/\/\S+$/i.test(link)) return res.status(400).json({ message: "The link should start with https://" });
    if (ev.closed) return res.status(409).json({ message: "That day's schedule is closed." });
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex + span > slotsIn(ev)) return res.status(400).json({ message: span === 2 ? "An hour doesn't fit there: the day ends at 10 pm." : "That time isn't on the schedule." });
    if (slotStartMs(ev, slotIndex) <= Date.now()) return res.status(400).json({ message: "That time has already passed." });

    // Taken, by anyone: every slot a booking holds, so an hour blocks both halves.
    const list = (await storage.listSignups(ev.id)).filter(active);
    const want = Array.from({ length: span }, (_, k) => slotIndex + k);
    const clash = list.find((s) => held(s).some((i) => want.includes(i)));
    if (clash) {
      const mine = clash.email.trim().toLowerCase() === email;
      return res.status(409).json({ message: mine ? "You already have this time. It's in your account." : span === 2 ? "Part of that hour was just taken. Pick another time, or take 30 minutes." : "Someone just took that time. Pick another." });
    }
    // As many as they like across the week, but on any one day at most one
    // morning and one afternoon, so each day has room for everyone (24 Oct).
    const half = (i: number) => (Number(new Date(slotStartMs(ev, i)).toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" })) < 12 ? "morning" : "afternoon");
    const sameHalf = list.find((s) => s.email.trim().toLowerCase() === email && half(s.slotIndex) === half(slotIndex));
    if (sameHalf) return res.status(409).json({ message: `You already have a ${half(slotIndex)} time that day. Pick ${half(slotIndex) === "morning" ? "an afternoon" : "a morning"} time, or another day.` });

    // Their photo goes on the station's on-air graphics: one on file, or the one they just added.
    let profile = await storage.getProfileByEmail(email);
    let photoUrl = profile?.photoUrl || "";
    if ((req as any).file) {
      try {
        const saved = await d.savePhoto((req as any).file.buffer);
        photoUrl = saved.url;
        profile = await storage.upsertProfile(email, { photoUrl: saved.url, photoOriginalUrl: saved.originalUrl } as any);
      } catch {
        return res.status(400).json({ message: "That photo couldn't be used. Try a different one (a JPG or PNG)." });
      }
    }
    if (!photoUrl) return res.status(400).json({ message: "Add a photo of yourself: it shows on screen while you're on." });
    const youtube = /youtube\.com|youtu\.be/i.test(link);
    profile = await storage.upsertProfile(email, {
      hostName,
      ...(phone ? { phone } : {}),
      ...(!profile?.podcastName ? { podcastName: showName } : {}),
      ...(link && youtube && !profile?.youtubeUrl ? { youtubeUrl: link } : {}),
      ...(link && !youtube && !profile?.rssUrl ? { rssUrl: link } : {}),
    } as any);
    await storage.upsertEventShow(email, ev.id, { showName, showFormat, interviewNeed: "none" });

    const parsed = insertSignupSchema.safeParse({
      eventId: ev.id,
      slotIndex,
      slotSpan: span,
      podcastName: showName,
      hostName,
      email,
      phone: phone || profile.phone,
      numPeople: profile.numPeople || 1,
      hasVideoIntro: false,
      hasVideoOutro: false,
      hasSlides: false,
      hasImages: false,
      needsInterviewer: false,
      socialLinks: profile.socialLinks,
      rssUrl: profile.rssUrl,
      youtubeUrl: profile.youtubeUrl,
      socialAccounts: profile.socialAccounts,
      showFormat,
      branch: profile.branch,
      serviceStatus: profile.serviceStatus,
      notes: about,
      timezone: String(b.timezone ?? "").slice(0, 60),
      photoUrl,
    });
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Something in the form isn't right." });
    const created = await storage.createSignup(parsed.data);
    // Which link brought them (?src= on /radio/book, e.g. a social post or email-radio-dec7), for the per-source count.
    const src = cleanSrc(b.src);
    if (src) await storage.setSetting(`${SRC_PREFIX}${created.id}`, src).catch(() => {});
    const origin = `${req.protocol}://${req.get("host")}`;
    const all = (await storage.listSignups(ev.id)).filter(active);
    await Promise.allSettled([
      d.sendConfirmation(created, ev, origin),
      d.notifyOrganiser(created, ev, origin, all.reduce((n, s) => n + (s.slotSpan || 1), 0), slotsIn(ev)),
    ]);
    res.status(201).json({ vod: await vodStatus(ev, created), id: created.id, show: created.podcastName, host: created.hostName, photo: created.photoUrl, day: ev.name, startAtUtc: new Date(slotStartMs(ev, slotIndex)).toISOString(), endAtUtc: new Date(slotStartMs(ev, slotIndex + span)).toISOString(), calendar: d.calendarFor(created, ev, origin) });
  });
}

/**
 * Radio's week in one admin call (1 Dec, Andrew's yes): the one studio (setting dx:studio, plus its name) and
 * the days, each made once by slug (digital-experience-<date>) from the last full Radio day, then added to
 * dx:events. Old ids stay for history. Calling it again changes nothing that's already there; dryRun: true
 * says what it would do and writes nothing. Order matters: dx:studio first, so no new day makes a studio.
 */
/** A booking's source lives in site_settings "dx:src:<signupId>" (1 Dec: Social's Radio posts), so signups keeps its columns. */
const SRC_PREFIX = "dx:src:";
const cleanSrc = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 60) : "");

export function registerRadioSetup(app: Express, requireAdmin: RequestHandler): void {
  /** Radio bookings by the link that brought them: bookings, hours and cancellations per src ("" = no src). */
  app.get("/api/admin/radio/sources", requireAdmin, async (_req, res) => {
    const rows = await db.select({ key: siteSettings.key, value: siteSettings.value }).from(siteSettings).where(like(siteSettings.key, `${SRC_PREFIX}%`));
    const srcOf = new Map(rows.map((r) => [Number(r.key.slice(SRC_PREFIX.length)), r.value]));
    const ids = await dxEventIds();
    const by = new Map<string, { src: string; bookings: number; hours: number; cancelled: number }>();
    for (const id of ids) {
      for (const s of await storage.listSignups(id)) {
        const src = srcOf.get(s.id) ?? "";
        const t = by.get(src) ?? { src, bookings: 0, hours: 0, cancelled: 0 };
        if (s.status === "cancelled") t.cancelled++;
        else { t.bookings++; t.hours += ((s.slotSpan || 1) * 30) / 60; }
        by.set(src, t);
      }
    }
    res.json({ sources: Array.from(by.values()).sort((a, b) => b.bookings - a.bookings || a.src.localeCompare(b.src)) });
  });

  app.post("/api/admin/radio/setup", requireAdmin, async (req, res) => {
    const b = req.body ?? {};
    const dryRun = b.dryRun === true;
    const studioId = Number(b.studioId) || 0;
    const studioName = typeof b.studioName === "string" ? b.studioName.trim().slice(0, 80) : "";
    const dates: string[] = Array.isArray(b.dates) ? Array.from(new Set<string>(b.dates.filter((d: unknown) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)))) : [];
    if (!studioId && !dates.length) return res.status(400).json({ message: "Nothing to do: send studioId, dates, or both." });
    if (dates.length > 10) return res.status(400).json({ message: "Ten days at most in one go." });
    const studio = studioId ? await storage.getStudioById(studioId) : undefined;
    if (studioId && !studio) return res.status(404).json({ message: `There's no studio ${studioId}.` });

    const ids = await dxEventIds();
    const all = await storage.listEvents();
    const template = ids.map((id) => all.find((e) => e.id === id)).filter((e): e is EventRow => !!e && e.durationHours >= 10).pop();
    if (dates.length && !template) return res.status(409).json({ message: "No full Radio day to copy from." });
    const bySlug = new Map(all.map((e) => [e.slug, e]));
    const days = dates.map((d) => {
      const noon = new Date(`${d}T12:00:00Z`);
      // 7 am Eastern: 12:00Z in winter, 11:00Z in summer.
      const etHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(noon));
      const startAtUtc = new Date(noon.getTime() - (etHour - 7) * 3600_000).toISOString();
      const label = noon.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
      const wd = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][noon.getUTCDay()];
      const slug = `digital-experience-${d}`;
      return { date: d, slug, name: `MilitaryVoices Radio · ${label}`, startAtUtc, wd, existing: bySlug.get(slug)?.id ?? null };
    });
    const studioBefore = studio && { id: studio.id, name: studio.name, eventId: studio.eventId };
    const setting = (await storage.getSetting("dx:studio")) ?? "";
    if (dryRun) return res.json({ dryRun: true, dxStudio: setting, studio: studioBefore, studioName, days, dxEvents: ids, template: template?.id ?? null });

    if (studio) {
      await storage.setSetting("dx:studio", String(studio.id));
      if (studioName && studioName !== studio.name) await storage.updateStudio(studio.id, { name: studioName });
    }
    const made: number[] = [];
    for (const day of days) {
      if (day.existing) continue;
      const { id: _id, createdAt: _c, adminPassword: _p, ...base } = template as EventRow;
      const ev = await storage.createEvent({
        ...base,
        slug: day.slug,
        name: day.name,
        startAtUtc: day.startAtUtc,
        imageUrl: base.imageUrl.replace(/\/dx\/\w+\.jpg/, `/dx/${day.wd}.jpg`),
        isFeatured: false,
        visible: false,
        closed: false,
      } as any);
      day.existing = ev.id;
      made.push(ev.id);
    }
    const next = [...ids, ...days.map((d) => d.existing as number).filter((id) => !ids.includes(id))];
    if (next.length !== ids.length) await storage.setSetting("dx:events", JSON.stringify(next));
    const after = studio && (await storage.getStudioById(studio.id));
    res.json({ dxStudio: (await storage.getSetting("dx:studio")) ?? "", studio: after && { id: after.id, name: after.name, eventId: after.eventId }, made, days, dxEvents: next });
  });
}
