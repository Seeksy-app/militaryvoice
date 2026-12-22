// Add to Events (22 Dec 2026): episodes and scheduled shows as calendar entries, the button each one gets, and the one
// quiet nudge. Run: npx tsx --test script/episode-event.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { draftFromEpisode, draftFromScheduled, hostZone, isShowEvent, minutesOf, nudgeFor, occasionOf, onPublicCalendar, shortNotes, showEventCta } from "../shared/episodeEvent.js";

const NOW = Date.parse("2026-12-22T18:00:00.000Z");
const show = { id: 7, title: "The Example Hour", artworkUrl: "https://cdn.example.com/cover.jpg" };
const ep = (o: Partial<Parameters<typeof draftFromEpisode>[0]> = {}) => ({ id: 41, title: "Coming home", description: "<p>We talk about <b>coming home</b>.</p> https://example.com/x", publishedAt: "2026-12-26T14:00:00.000Z", durationSec: 2710, status: "published", artworkUrl: "", ...o });

test("each kind says its one button, and nothing else gets one", () => {
  assert.equal(showEventCta(occasionOf("episode")), "Listen");
  assert.equal(showEventCta(occasionOf("live")), "Watch");
  assert.equal(showEventCta(occasionOf("recording")), "See the show");
  assert.equal(showEventCta("National Military Podcast Day"), null);
  assert.equal(showEventCta(""), null);
  assert.ok(isShowEvent("Podcast episode"));
  assert.ok(!isShowEvent("Personal studio"));
});

test("a scheduled episode is upcoming, on its own time and length, with the show's cover and name", () => {
  const d = draftFromEpisode(ep(), show, "https://www.militaryvoices.io/x/show/coming-home-h41", NOW)!;
  assert.equal(d.source, "episode:41");
  assert.equal(d.when, "upcoming");
  assert.equal(d.kind, "episode");
  assert.equal(d.startAtUtc, "2026-12-26T14:00:00.000Z");
  assert.equal(d.endAtUtc, "2026-12-26T14:45:00.000Z"); // 45 min 10 s → 45
  assert.equal(d.imageUrl, show.artworkUrl);
  assert.equal(d.showName, "The Example Hour");
  assert.equal(d.timezone, "America/New_York");
  assert.equal(d.description, "We talk about coming home.");
});

test("an episode out already is past; a draft is never a calendar entry", () => {
  assert.equal(draftFromEpisode(ep({ publishedAt: "2026-12-20T12:00:00.000Z" }), show, "", NOW)!.when, "past");
  assert.equal(draftFromEpisode(ep({ status: "draft" }), show, "", NOW), null);
  assert.equal(draftFromEpisode(ep({ publishedAt: "" }), show, "", NOW), null);
  assert.equal(draftFromEpisode(ep({ artworkUrl: "https://cdn.example.com/ep.jpg" }), show, "", NOW)!.imageUrl, "https://cdn.example.com/ep.jpg");
});

test("notes come out short and plain, cut at a word", () => {
  assert.equal(shortNotes("<p>One &amp; two</p><p>three</p>"), "One & two three");
  const long = shortNotes("word ".repeat(200), 50);
  assert.ok(long.length <= 51 && long.endsWith("…") && !long.includes("  "));
});

test("lengths round to 15 minutes, an hour when unknown", () => {
  assert.equal(minutesOf(0), 60);
  assert.equal(minutesOf(300), 15);
  assert.equal(minutesOf(3700), 75);
  assert.equal(minutesOf(99999), 240);
});

test("a scheduled show: Watch when live, See the show for a recording; missed and past ones are left out", () => {
  const row = { key: "setup:abc", title: "The Example Hour", guest: "Guest Name", at: "2026-12-22T21:00:00.000Z", tz: "America/Chicago", state: "scheduled" };
  const live = draftFromScheduled(row, show, true, "https://www.militaryvoices.io/x/live", NOW)!;
  assert.equal(live.kind, "live");
  assert.equal(live.name, "The Example Hour with Guest Name");
  assert.equal(live.timezone, "America/Chicago");
  assert.equal(live.endAtUtc, "2026-12-22T22:00:00.000Z");
  assert.equal(draftFromScheduled(row, show, false, "", NOW)!.kind, "recording");
  assert.equal(draftFromScheduled({ ...row, state: "missed" }, show, true, "", NOW), null);
  assert.equal(draftFromScheduled({ ...row, at: "2026-12-22T17:00:00.000Z" }, show, true, "", NOW), null);
});

test("the nudge: the newest episode out this week that isn't on the calendar and wasn't told Not now", () => {
  const d = (id: number, at: string, eventId: number | null = null) => ({ source: `episode:${id}`, kind: "episode" as const, when: "past" as const, startAtUtc: at, eventId });
  const list = [d(1, "2026-12-21T12:00:00.000Z"), d(2, "2026-12-19T12:00:00.000Z"), d(3, "2026-12-01T12:00:00.000Z")];
  assert.equal(nudgeFor(list, new Set(), NOW), 1);
  assert.equal(nudgeFor(list, new Set([1]), NOW), 2);
  assert.equal(nudgeFor([d(1, "2026-12-21T12:00:00.000Z", 9), list[1]], new Set(), NOW), 2);
  assert.equal(nudgeFor([list[2]], new Set(), NOW), null); // older than a week
  assert.equal(nudgeFor([{ ...list[0], when: "upcoming" as const }], new Set(), NOW), null); // not out yet
});

test("the public list keeps member, lineup and show events and leaves out the legacy MV-run ones", () => {
  assert.equal(onPublicCalendar({ kind: "me" }), true);
  assert.equal(onPublicCalendar({ kind: "lineup" }), true);
  assert.equal(onPublicCalendar({ kind: "" }), false);
  assert.equal(onPublicCalendar({ kind: "  " }), false);
  assert.equal(onPublicCalendar({ kind: null }), false);
  assert.equal(onPublicCalendar({}), false);
});

test("episodes read in the zone of the host's latest scheduled recording, else Eastern", () => {
  assert.equal(hostZone([]), "America/New_York");
  assert.equal(hostZone([{ at: "2026-12-23T00:30:00.000Z", tz: "America/Chicago" }, { at: "2027-01-04T23:30:00.000Z", tz: "America/Denver" }]), "America/Denver");
  assert.equal(hostZone([{ at: "2026-12-23T00:30:00.000Z", tz: "America/Chicago" }, { at: "2027-01-04T23:30:00.000Z", tz: "Not/AZone" }]), "America/Chicago");
  assert.equal(hostZone([{ at: "", tz: "America/Chicago" }, { at: "2026-12-23T00:30:00.000Z", tz: "" }]), "America/New_York");
  const d = draftFromEpisode(ep(), show, "https://example.com/e", NOW, hostZone([{ at: "2026-12-23T00:30:00.000Z", tz: "America/Chicago" }]));
  assert.equal(d?.timezone, "America/Chicago");
});
