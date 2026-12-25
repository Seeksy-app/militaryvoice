// "Build studio" on the Guest calendar (Andrew via PM, 24 Dec 2026): one press makes a saved studio for a guest, so the host
// doesn't copy an old one by hand. Named for the guest, on their date (Coming up on Studios), the host's usual scenes and
// look, an empty teleprompter. It never makes a second one, never opens it, and never deletes one: studioSetups.ts keeps it.
//
// The usual look is the studio they recorded in (or went live from) last. What was that guest's own is left out:
//  - anything with a guest's name in it: a clip, a picture, a banner, a scene's name;
//  - a clip, a scene's picture, a banner or a profile that only that one studio has, when there are others to compare with.
//    What the host uses every time is in the others too. Nothing is deleted: the old studio and the uploads stay.
// The logo, backgrounds, style, intro, outro, sounds and music stay (unless they carry a guest's name).
import type { Express, RequestHandler } from "express";
import { storage } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { clean, freshLook, type Asset, type Look, type Profile } from "./roomKit.js";
import { makeGuestStudio, type SavedStudio } from "./studioSetups.js";
import { roomInviteLink } from "./myStudio.js";
import type { GuestCalendar } from "../shared/guestCalendar.js";

type Kept = Omit<Look, "rev">;
const plain = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['\u2019`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Does this text name one of them? "Jane Doe", "jane-doe.mp4", "JaneDoe_final", "Doe, Jane". A first name alone could be anybody. */
export function naming(names: string[]): (text: string | undefined | null) => boolean {
  const list = names.map((n) => plain(n).split(" ").filter((w) => w.length > 1)).filter((w) => w.length > 1);
  return (text) => {
    const words = plain(text ?? "").split(" "), run = words.join("");
    return list.some((n) => (n.join("").length > 5 && run.includes(n.join(""))) || [n[0], n[n.length - 1]].every((w) => words.includes(w)));
  };
}

/** The studio they recorded in last, else the one they used last. null: they have none. */
export function usualStudio<T extends Pick<SavedStudio, "auto" | "sessions" | "status" | "usedAt" | "guest">>(list: T[]): T | null {
  const own = list.filter((x) => !x.auto);
  const last = (x: T) => (x.sessions ?? []).map((s) => s.at).sort().pop() ?? "";
  const newest = (xs: T[], at: (x: T) => string) => [...xs].sort((a, b) => at(b).localeCompare(at(a)))[0] ?? null;
  return newest(own.filter(last), last) ?? newest(own.filter((x) => x.status === "recorded" || x.status === "live"), (x) => x.usedAt)
    // Never recorded: a studio they set up themselves before one we made for another guest.
    ?? newest(own.filter((x) => !x.guest), (x) => x.usedAt) ?? newest(own, (x) => x.usedAt);
}

const BLANK: Profile = { who: "", photo: null, name: "", title: "", line: "", links: [] };

/** The look without its guest. `others` are the host's other saved studios; `host` is the host's own name. */
export function withoutGuest(look: Kept, others: Kept[], guests: string[], host: string): Kept {
  const isHost = naming([host]), named = naming(guests.filter((g) => plain(g) !== plain(host)));
  const used = new Set<string>(), said = new Set<string>(), people = new Set<string>();
  for (const o of others) {
    for (const v of o.videos ?? []) used.add(v.asset.id);
    for (const b of o.banners ?? []) said.add(plain(b.text));
    for (const s of o.scenes) { if (s.media) used.add(s.media.id); if (s.profile?.name) people.add(plain(s.profile.name)); }
  }
  const usual = (seen: boolean) => !others.length || seen;
  const ok = (a: Asset | null | undefined) => !!a && !named(a.name) && usual(used.has(a.id));
  const bg = <B extends Look["background"] | undefined>(b: B): B | Look["background"] => (b?.kind === "image" && named(b.asset.name) ? { kind: "color", value: "blue" } : b);
  const banners = (look.banners ?? []).filter((b) => !named(b.text) && usual(said.has(plain(b.text))));
  return {
    ...look, banners, background: bg(look.background) as Look["background"],
    backgrounds: (look.backgrounds ?? []).filter((a) => !named(a.name)),
    intro: look.intro && named(look.intro.name) ? null : look.intro, outro: look.outro && named(look.outro.name) ? null : look.outro,
    videos: (look.videos ?? []).filter((v) => (v.role ? !named(v.asset.name) : ok(v.asset))),
    scenes: look.scenes.map((s) => ({
      ...s, name: named(s.name) ? "Guest" : s.name,
      // Who was on stage, and which box was whose, were that day's people.
      stage: [], ...(s.boxes ? { boxes: s.boxes.map((b) => (b.who && b.who !== "host" ? { ...b, who: "next" } : b)) } : {}),
      ...(s.look ? { look: { ...s.look, background: bg(s.look.background) } } : {}),
      ...(s.media ? { media: ok(s.media) ? s.media : null } : {}),
      ...(s.profile ? { profile: isHost(s.profile.name) || (others.length > 0 && !!s.profile.name && !named(s.profile.name) && people.has(plain(s.profile.name))) ? { ...s.profile, who: "" } : BLANK } : {}),
    })),
  };
}

export function registerGuestStudio(app: Express, requireHostSession: RequestHandler, calendarOf: (email: string) => Promise<GuestCalendar>) {
  /** { inviteId, bookingId }, either or both → { setupId, name, made }. made is false when the guest already has a studio: that one. */
  app.post("/api/host/guest-studio", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const owner = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const id = (v: unknown) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);
    const invite = id(req.body?.inviteId), booking = id(req.body?.bookingId);
    if (!invite && !booking) return res.status(400).json({ message: "Pick a guest first." });
    const cal = await calendarOf(owner);
    const row = cal.rows.find((r) => (invite ? r.invite?.id === invite : r.who.includes(`b:${booking}`)));
    if (!row) return res.status(404).json({ message: "That guest isn't on your calendar any more." });
    if (row.past) return res.status(400).json({ message: "That recording time has passed. Pick a new time with your guest first." });
    if (!row.sched || !row.at) return res.status(400).json({ message: "Your guest doesn't have a time yet. You can build the studio once they do." });
    if (row.sched.where === "zoom") return res.status(400).json({ message: "This recording isn't in your studio, so it doesn't need one." });
    const profile = await storage.getProfileByEmail(owner).catch(() => undefined);
    // Their room, made the first time (nothing else of it is touched).
    await roomInviteLink(owner);
    const out = await makeGuestStudio(owner, { who: row.who, name: row.name.replace(/\s+/g, " ").trim() || "Guest", at: row.at, tz: row.sched.tz || cal.tz || "America/New_York", showId: row.invite?.showId ?? null, inviteId: row.invite?.id ?? null },
      (list, open, room, assets) => {
        const from = usualStudio(list), { rev: _rev, ...fresh } = freshLook();
        if (!from) return fresh;
        // The one that's open: as the room has it now, which its saved copy may be a moment behind.
        const look = from.id === open && room.scenes.length ? room : from.look;
        // A guest who canceled is off the calendar, but the studio made for them still knows their name.
        const guests = [...cal.rows.map((r) => r.name), ...list.flatMap((x) => (x.guest ? [x.guest.name] : []))];
        const kept = clean(withoutGuest(look, list.filter((x) => !x.auto && x.id !== from.id).map((x) => x.look), guests, profile?.hostName ?? ""), assets);
        if (typeof kept === "string") return fresh;
        const { rev: _r, ...rest } = kept;
        return rest;
      }, row.sched.setupId);
    if ("status" in out) return res.status(out.status).json({ message: out.message });
    res.json(out);
  });
}
