// Add to Events (Andrew, 22 Dec 2026: "Add to Events, each podcast that is published … so we have a calendar"). An episode
// or a scheduled show becomes an ordinary member event ("Just me", online, nothing to sign up for). Its occasion says what
// it is, so /events and the event page say Listen, Watch or See the show and go straight to joinUrl. Pure: shared by the
// server (server/addToEvents.ts) and the screens, tested in script/episode-event.test.ts.

export const EPISODE_OCCASION = "Podcast episode";
export const LIVE_OCCASION = "Live show";
export const RECORDING_OCCASION = "Recording";
const OCCASIONS = [EPISODE_OCCASION, LIVE_OCCASION, RECORDING_OCCASION];

/** An event made from an episode or a scheduled show? */
export const isShowEvent = (occasion: string | null | undefined) => OCCASIONS.includes(String(occasion ?? ""));
/** The one button such an event has, in place of Register or Join here; null for every other event. */
export function showEventCta(occasion: string | null | undefined): "Listen" | "Watch" | "See the show" | null {
  if (occasion === EPISODE_OCCASION) return "Listen";
  if (occasion === LIVE_OCCASION) return "Watch";
  if (occasion === RECORDING_OCCASION) return "See the show";
  return null;
}

export type ShowEventKind = "episode" | "live" | "recording";
export const occasionOf = (k: ShowEventKind) => (k === "episode" ? EPISODE_OCCASION : k === "live" ? LIVE_OCCASION : RECORDING_OCCASION);

/** What the host checks before pressing Add (and what an admin preview lists). */
export type ShowEventDraft = {
  /** episode:<id> | sched:<scheduled row key> */
  source: string;
  kind: ShowEventKind;
  /** upcoming (scheduled episode or show) | past (an episode already out). */
  when: "upcoming" | "past";
  name: string;
  /** The show's name: the event's tagline, under its title on /events. */
  showName: string;
  description: string;
  startAtUtc: string;
  endAtUtc: string;
  timezone: string;
  imageUrl: string;
  /** Where Listen / Watch / See the show goes. */
  link: string;
  /** The event already made from it, if any. */
  eventId: number | null;
  pageUrl: string;
};

const DEFAULT_TZ = "America/New_York";
const MIN = 60_000;

/** Show notes as one short plain paragraph: no tags, no links, at most `max` characters, cut at a word. */
export function shortNotes(notes: string, max = 300): string {
  const text = String(notes ?? "")
    .replace(/<\s*br\s*\/?>/gi, " ").replace(/<\/(p|div|li|h[1-6])>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "’").replace(/&quot;/g, "\"")
    .replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ").replace(/\s+([.,;:!?])/g, "$1").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.–-]+$/, "")}…`;
}

/** Its length on the calendar: the episode's own, rounded to 15 minutes (at least 15, at most 4 hours); 60 minutes when unknown. */
export function minutesOf(durationSec: number | null | undefined): number {
  const m = Math.round((Number(durationSec) || 0) / 60);
  if (m <= 0) return 60;
  return Math.min(240, Math.max(15, Math.ceil(m / 15) * 15));
}

export type EpisodeIn = { id: number; title: string; description: string; publishedAt: string; durationSec: number; status: string; artworkUrl: string };
export type ShowIn = { id: number; title: string; artworkUrl: string };

/** A published episode (out already, or scheduled) as an event draft; null for a draft or one with no time. */
export function draftFromEpisode(ep: EpisodeIn, show: ShowIn, link: string, now: number, tz = DEFAULT_TZ): Omit<ShowEventDraft, "eventId" | "pageUrl"> | null {
  if (ep.status !== "published" || !ep.publishedAt || !Number.isFinite(Date.parse(ep.publishedAt))) return null;
  const start = Date.parse(ep.publishedAt);
  return {
    source: `episode:${ep.id}`, kind: "episode", when: start > now ? "upcoming" : "past",
    name: ep.title.trim().slice(0, 120) || "New episode", showName: show.title.trim().slice(0, 200),
    description: shortNotes(ep.description), startAtUtc: new Date(start).toISOString(), endAtUtc: new Date(start + minutesOf(ep.durationSec) * MIN).toISOString(),
    timezone: tz, imageUrl: ep.artworkUrl || show.artworkUrl, link,
  };
}

export type ScheduledIn = { key: string; title: string; guest: string; at: string; tz: string; state: string };

/** A scheduled studio show or recording as an event draft; null once it's past or missed. */
export function draftFromScheduled(row: ScheduledIn, show: ShowIn | null, live: boolean, link: string, now: number): Omit<ShowEventDraft, "eventId" | "pageUrl"> | null {
  const start = Date.parse(row.at);
  if (row.state !== "scheduled" || !Number.isFinite(start) || start <= now) return null;
  const title = row.title.trim() || show?.title.trim() || "Upcoming show";
  const withGuest = row.guest && !title.includes(row.guest) ? `${title} with ${row.guest}` : title;
  return {
    source: `sched:${row.key}`, kind: live ? "live" : "recording", when: "upcoming",
    name: withGuest.slice(0, 120), showName: (show?.title ?? "").trim().slice(0, 200),
    description: row.guest ? `${live ? "Live" : "Recording"} with ${row.guest}.` : "",
    startAtUtc: new Date(start).toISOString(), endAtUtc: new Date(start + 60 * MIN).toISOString(),
    timezone: row.tz || DEFAULT_TZ, imageUrl: show?.artworkUrl ?? "", link,
  };
}

/**
 * The one quiet nudge (Andrew via PM, 22 Dec): the newest episode out in the last 7 days that isn't on the calendar and
 * wasn't answered "Not now". Its id, or null.
 */
export function nudgeFor(drafts: Pick<ShowEventDraft, "source" | "kind" | "when" | "startAtUtc" | "eventId">[], dismissed: Set<number>, now: number): number | null {
  const week = 7 * 24 * 60 * MIN;
  const open = drafts
    .filter((d) => d.kind === "episode" && d.when === "past" && !d.eventId && now - Date.parse(d.startAtUtc) <= week)
    .map((d) => ({ id: Number(d.source.slice("episode:".length)), at: Date.parse(d.startAtUtc) }))
    .filter((d) => d.id && !dismissed.has(d.id))
    .sort((a, b) => b.at - a.at);
  return open[0]?.id ?? null;
}

/**
 * Which events the public /events list shows (PM, 22 Dec): only events with a kind, a member's own ("me") or a lineup.
 * The legacy MilitaryVoices-run featured events (the 5 Oct one, kind "") stay off the list, so no MV-run event name shows
 * in public copy; their own pages are untouched.
 */
export function onPublicCalendar(e: { kind?: string | null }): boolean {
  return !!(e.kind ?? "").trim();
}

/**
 * The zone a host's episode events read in (PM, 22 Dec: one show, one zone): the zone of their latest scheduled recording,
 * else Eastern. Shows have no zone of their own; the studio booking does.
 */
export function hostZone(rows: { at?: string | null; tz?: string | null }[]): string {
  const ok = (tz: string) => { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; } };
  const latest = rows
    .filter((r) => r.tz && ok(r.tz) && Number.isFinite(Date.parse(r.at ?? "")))
    .sort((a, b) => Date.parse(b.at!) - Date.parse(a.at!))[0];
  return latest?.tz || DEFAULT_TZ;
}
