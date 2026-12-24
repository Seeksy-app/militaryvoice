// "Scheduled" rows on Podcast → Episodes (21 Dec 2026). The rules in server/scheduledRecordings.ts, with Riccoh's two-show case.
// Run: npx tsx --test script/scheduled-recordings.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildScheduled, showByName, type BuildIn } from "../server/scheduledRecordings.js";

const NOW = Date.parse("2026-12-21T15:00:00.000Z");
const WV = { id: 11, slug: "warriors-voice", title: "The Warriors' Voice" };
const DD = { id: 3, slug: "devil-dawg", title: "Devil Dawg Double Dare" };
const iso = (ms: number) => new Date(ms).toISOString();
const at22 = "2026-12-22T21:00:00.000Z"; // Tue Dec 22, 3:00 PM CT
const base = (o: Partial<BuildIn> = {}): BuildIn => ({
  now: NOW, shows: [DD, WV], nameShow: WV, studioShowId: null, setups: [], invites: [], bookings: [], bookingTz: "", recordings: [], ...o,
});
const setup = (o: Partial<BuildIn["setups"][number]> = {}) => ({ id: "2d66d5f661", name: "From PFC to Retired Marine to Author with Chas Henry", showId: null, scheduledAt: at22, tz: "America/Chicago", ...o });
const invite = (o: Partial<BuildIn["invites"][number]> = {}) => ({ id: 1, guestName: "Chas Henry", whenIso: at22, showId: 0, studioSetup: "", zoomLink: "https://zoom.us/j/1", ...o });

test("Riccoh's studio session lands under The Warriors' Voice, in the studio's own zone", () => {
  // His setup has no show of its own; the studio is set to The Warriors' Voice.
  const rows = buildScheduled(base({ setups: [setup()], studioShowId: 11 }));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].showId, 11);
  assert.equal(rows[0].tz, "America/Chicago");
  assert.equal(rows[0].state, "scheduled");
  assert.equal(rows[0].setupId, "2d66d5f661");
  assert.equal(rows[0].where, "studio");
});

test("a session's own show wins over the studio's, and over an invite's", () => {
  assert.equal(buildScheduled(base({ setups: [setup({ showId: 3 })], studioShowId: 11 }))[0].showId, 3);
  assert.equal(buildScheduled(base({ setups: [setup()], studioShowId: 3, invites: [invite({ showId: 11, studioSetup: "2d66d5f661" })] }))[0].showId, 11);
});

test("two shows and nothing that says which: no show (the list shows it under each)", () => {
  const rows = buildScheduled(base({ setups: [setup()], nameShow: null, studioShowId: null }));
  assert.equal(rows[0].showId, null);
});

test("one show: everything sits under it", () => {
  const rows = buildScheduled(base({ shows: [WV], nameShow: null, setups: [setup()], invites: [invite({ id: 2, whenIso: "2026-12-30T15:00:00.000Z" })] }));
  assert.deepEqual(rows.map((r) => r.showId), [11, 11]);
});

test("an invite and a session for the same recording are one row, with the guest's name", () => {
  const byStudio = buildScheduled(base({ setups: [setup()], studioShowId: 11, invites: [invite({ studioSetup: "2d66d5f661" })] }));
  assert.equal(byStudio.length, 1);
  assert.equal(byStudio[0].guest, "Chas Henry");
  assert.equal(byStudio[0].inviteId, 1);
  // No studio on the invite: the one within an hour of the session is it.
  const near = buildScheduled(base({ setups: [setup()], studioShowId: 11, invites: [invite({ whenIso: iso(Date.parse(at22) + 30 * 60_000) })] }));
  assert.equal(near.length, 1);
  assert.equal(near[0].guest, "Chas Henry");
  // Two hours apart: two recordings.
  const far = buildScheduled(base({ setups: [setup()], studioShowId: 11, invites: [invite({ whenIso: iso(Date.parse(at22) + 2 * 3600_000) })] }));
  assert.equal(far.length, 2);
});

test("an invite on Zoom is a row of its own, under the show it was picked for", () => {
  const rows = buildScheduled(base({ invites: [invite({ showId: 3, zoomLink: "https://zoom.us/j/9" })] }));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].showId, 3);
  assert.equal(rows[0].where, "zoom");
  assert.equal(rows[0].title, "Recording with Chas Henry");
  assert.equal(rows[0].setupId, null);
  assert.equal(rows[0].inviteId, 1);
});

test("an invite to the studio room with no studio row reads as a studio recording", () => {
  const rows = buildScheduled(base({ invites: [invite({ zoomLink: "https://www.militaryvoices.io/my-studio/join/abc" })] }));
  assert.equal(rows[0].where, "studio");
});

test("a Radio booth invite is a Radio show, not one of theirs", () => {
  assert.equal(buildScheduled(base({ invites: [invite({ zoomLink: "https://www.militaryvoices.io/booth/12?g=x" })] })).length, 0);
});

test("a booking with an invite shows through the invite; one without is its own row", () => {
  const withInvite = buildScheduled(base({ invites: [invite()], bookings: [{ id: 5, guestName: "Chas Henry", start: at22, inviteId: 1 }] }));
  assert.equal(withInvite.length, 1);
  const alone = buildScheduled(base({ bookings: [{ id: 6, guestName: "Pat Lee", start: "2026-12-23T15:00:00.000Z", inviteId: 0 }], bookingTz: "America/Denver" }));
  assert.equal(alone.length, 1);
  assert.equal(alone[0].where, "booking");
  assert.equal(alone[0].tz, "America/Denver");
  assert.equal(alone[0].showId, 11);
});

test("once recorded the row is gone (the draft takes its place), whatever its source", () => {
  const started = iso(Date.parse(at22) + 2 * 60_000);
  const all = base({ setups: [setup()], studioShowId: 11, invites: [invite({ id: 2, whenIso: "2026-12-24T15:00:00.000Z" })], bookings: [{ id: 6, guestName: "Pat Lee", start: "2026-12-25T15:00:00.000Z", inviteId: 0 }], recordings: [{ startedAt: started }, { startedAt: "2026-12-24T15:05:00.000Z" }, { startedAt: "2026-12-25T14:50:00.000Z" }] });
  assert.equal(buildScheduled(all).length, 0);
  // Its invite does not come back as a second row once its session is recorded.
  assert.equal(buildScheduled(base({ setups: [setup()], studioShowId: 11, invites: [invite({ studioSetup: "2d66d5f661" })], recordings: [{ startedAt: started }] })).length, 0);
});

test("a recording well away from the time is not it", () => {
  const rows = buildScheduled(base({ setups: [setup()], studioShowId: 11, recordings: [{ startedAt: iso(Date.parse(at22) - 4 * 3600_000) }, { startedAt: iso(Date.parse(at22) + 20 * 3600_000) }] }));
  assert.equal(rows.length, 1);
});

test("past the time with nothing recorded: Not recorded yet for 24 hours, then gone", () => {
  const t = Date.parse("2026-12-20T21:00:00.000Z");
  const soon = buildScheduled(base({ now: t + 3 * 3600_000, setups: [setup({ scheduledAt: iso(t) })], studioShowId: 11 }));
  assert.equal(soon.length, 1);
  assert.equal(soon[0].state, "missed");
  const gone = buildScheduled(base({ now: t + 25 * 3600_000, setups: [setup({ scheduledAt: iso(t) })], studioShowId: 11 }));
  assert.equal(gone.length, 0);
});

test("coming ones first, soonest first; a missed one sits under them", () => {
  const rows = buildScheduled(base({
    studioShowId: 11,
    setups: [setup({ id: "b", scheduledAt: "2026-12-28T15:00:00.000Z" }), setup({ id: "a", scheduledAt: "2026-12-22T15:00:00.000Z" }), setup({ id: "m", scheduledAt: "2026-12-21T05:00:00.000Z" })],
  }));
  assert.deepEqual(rows.map((r) => r.setupId), ["a", "b", "m"]);
  assert.deepEqual(rows.map((r) => r.state), ["scheduled", "scheduled", "missed"]);
});

test("nothing scheduled, nothing shown; a bad time is skipped", () => {
  assert.equal(buildScheduled(base()).length, 0);
  assert.equal(buildScheduled(base({ setups: [setup({ scheduledAt: "soon" })], invites: [invite({ whenIso: "Tuesday" })] })).length, 0);
});

test("a show name matches leniently: Warriors' Voice is The Warriors' Voice (the 22 Dec live miss)", () => {
  const shows = [DD, WV] as never[];
  assert.equal(showByName(shows, "Warriors' Voice")?.id, 11);
  assert.equal(showByName(shows, "warriors voice")?.id, 11);
  assert.equal(showByName(shows, "The Warriors\u2019 Voice")?.id, 11);
  assert.equal(showByName(shows, "My studio", "Warriors' Voice")?.id, 11);
  assert.equal(showByName(shows, "Some other show"), null);
  assert.equal(showByName(shows, ""), null);
});

test("Riccoh, 22 Dec: his session, the booking for it, and two other bookings: three rows, each under The Warriors' Voice only", () => {
  const rows = buildScheduled(base({
    studioShowId: 11, nameShow: WV as never, bookingTz: "America/Chicago",
    setups: [setup()],
    bookings: [
      { id: 2, guestName: "Chas Henry", start: at22, inviteId: 0 },
      { id: 3, guestName: "Ronald Perez", start: "2026-12-23T00:30:00.000Z", inviteId: 0 },
      { id: 5, guestName: "Rodney Lawson", start: "2026-12-23T21:00:00.000Z", inviteId: 0 },
    ],
  }));
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.showId), [11, 11, 11]);
  assert.equal(rows[0].setupId, "2d66d5f661");
  assert.equal(rows[0].guest, "Chas Henry");
  assert.deepEqual(rows.slice(1).map((r) => r.guest), ["Ronald Perez", "Rodney Lawson"]);
  assert.deepEqual(rows.slice(1).map((r) => r.where), ["booking", "booking"]);
  assert.ok(rows.every((r) => r.tz === "America/Chicago" && r.state === "scheduled"));
});

test("a booking an hour or less from a session is that session; a different guest an hour apart is not merged into a named row", () => {
  const near = buildScheduled(base({ studioShowId: 11, setups: [setup()], bookings: [{ id: 2, guestName: "Chas Henry", start: iso(Date.parse(at22) + 20 * 60_000), inviteId: 0 }] }));
  assert.equal(near.length, 1);
  assert.equal(near[0].guest, "Chas Henry");
  const named = buildScheduled(base({ studioShowId: 11, setups: [setup()], invites: [invite({ studioSetup: "2d66d5f661" })], bookings: [{ id: 2, guestName: "Pat Lee", start: at22, inviteId: 0 }] }));
  assert.equal(named.length, 2);
});

// ---- The icons on a row (22 Dec): what Delete takes away, and where Invite / Reschedule go ----
import { deleteLines, inviteHref, type ScheduledRow } from "../shared/scheduledActions.js";
const rowOf = (o: Partial<ScheduledRow> = {}): ScheduledRow => ({ key: "k", showId: 11, title: "T", guest: "", at: at22, tz: "America/Chicago", state: "scheduled", setupId: null, inviteId: null, where: "studio", inviteIds: [], bookingIds: [], moveUrl: "", zoomLink: "", ...o });

test("rows carry the invitations and bookings behind them, so Delete takes them all", () => {
  const rows = buildScheduled(base({ setups: [setup({ id: "s1" })], studioShowId: 11, invites: [invite({ id: 7, studioSetup: "s1" }), invite({ id: 8, studioSetup: "s1" })], bookings: [{ id: 5, guestName: "Chas Henry", start: at22, inviteId: 7, token: "tok5" }] }));
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].inviteIds, [7, 8]);
  assert.deepEqual(rows[0].bookingIds, [5]);
  assert.equal(rows[0].setupId, "s1");
});

test("a booking on its own is its own row with its booking id; a Zoom row keeps its https link", () => {
  const alone = buildScheduled(base({ bookings: [{ id: 6, guestName: "Pat Lee", start: "2026-12-23T15:00:00.000Z", inviteId: 0, token: "t6" }] }));
  assert.deepEqual(alone[0].bookingIds, [6]);
  assert.deepEqual(alone[0].inviteIds, []);
  const zoom = buildScheduled(base({ invites: [invite({ id: 3, zoomLink: "https://zoom.us/j/99" })] }));
  assert.equal(zoom[0].where, "zoom");
  assert.equal(zoom[0].zoomLink, "https://zoom.us/j/99");
  const odd = buildScheduled(base({ invites: [invite({ id: 4, zoomLink: "javascript:alert(1)" })] }));
  assert.equal(odd[0].zoomLink, "");
});

test("Invite when nobody is invited yet: Guests with this show and time; Reschedule for a booking, then an invitation", () => {
  const none = inviteHref(rowOf({ setupId: "s1" }));
  assert.equal(none.label, "Invite");
  assert.ok(none.href.startsWith("/host/dashboard/guests?newInvite=1&show=11&when="));
  assert.equal(inviteHref(rowOf({ showId: null })).href.includes("show="), false);
  const booked = inviteHref(rowOf({ bookingIds: [5], moveUrl: "/someone/book/b/tok" }));
  assert.deepEqual([booked.label, booked.href, booked.newTab], ["Reschedule", "/someone/book/b/tok", true]);
  const invited = inviteHref(rowOf({ inviteIds: [7], inviteId: 7 }));
  assert.deepEqual([invited.label, invited.href], ["Reschedule", "/host/dashboard/guest-calendar?guest=invite-7"]);
});

test("Delete says only what will happen: the guest's email only with a booking, the studio kept, recordings untouched", () => {
  assert.deepEqual(deleteLines(rowOf({ setupId: "s1" })), ["Your studio stays; only its time is cleared.", "Your recordings and episodes aren't touched."]);
  const all = deleteLines(rowOf({ guest: "Chas Henry", bookingIds: [5], inviteIds: [7], setupId: "s1" }));
  assert.equal(all[0], "Chas Henry gets an email that it's cancelled.");
  assert.equal(all.length, 4);
  assert.equal(deleteLines(rowOf({ bookingIds: [5] }))[0], "Your guest gets an email that it's cancelled.");
});
