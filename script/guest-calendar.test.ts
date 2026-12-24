// Guest calendar's one list (24 Dec 2026): invitations, bookings and past guests, one row a person. shared/guestCalendar.ts.
// Run: npx tsx --test script/guest-calendar.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildGuests, deleteGuestLines, isNewAnswer, type GuestBookingIn, type GuestInviteView } from "../shared/guestCalendar.js";

const NOW = Date.parse("2026-12-24T18:00:00.000Z");
const H = 3600_000, D = 24 * H;
const at = (ms: number) => new Date(NOW + ms).toISOString();
const invite = (o: Partial<GuestInviteView> = {}): GuestInviteView => ({
  id: 1, guestName: "Guest One", guestEmail: "one@example.com", whenText: "", whenIso: "", zoomLink: "https://www.militaryvoices.io/my-studio/join/abc", linkLater: false, includeBooking: false,
  note: "", linkedinUrl: "", status: "invited", answers: {}, questions: [], showId: null, hasPhoto: false, invitedAt: at(-3 * D), answeredAt: "", answersSeenAt: "", notSent: false, usedRec: 0, briefId: null, link: "x", ...o,
});
const booking = (o: Partial<GuestBookingIn> = {}): GuestBookingIn => {
  const start = o.start ?? at(6 * D);
  return { id: 50, inviteId: 0, guestName: "Guest One", guestEmail: "one@example.com", start, end: new Date(Date.parse(start) + H / 2).toISOString(), note: "", token: "tok", ...o };
};
const build = (o: Partial<Parameters<typeof buildGuests>[0]> = {}) => buildGuests({ now: NOW, invites: [], bookings: [], scheduled: [], briefs: [], moveUrl: (t) => `/demo/book/b/${t}`, tz: "America/Chicago", ...o });

test("guests who booked on the booking page are on the list, and Waiting", () => {
  const r = build({ bookings: [booking({ id: 2, start: at(11 * D), guestName: "Guest Two", guestEmail: "two@example.com" }), booking()] });
  assert.deepEqual(r.map((x) => [x.key, x.tab, x.past]), [["booking-50", "waiting", false], ["booking-2", "waiting", false]]);
  assert.equal(r[0].sched?.moveUrl, "/demo/book/b/tok");
  assert.deepEqual(r[0].sched?.bookingIds, [50]);
});

test("a booking made from an invitation's link is that invitation's row", () => {
  const r = build({ invites: [invite({ whenIso: at(6 * D) })], bookings: [booking({ inviteId: 1, guestName: "G. One", guestEmail: "other@example.com" })] });
  assert.equal(r.length, 1);
  assert.equal(r[0].key, "invite-1");
  assert.deepEqual(r[0].bookingIds, [50]);
});

test("the same person booking without the link is still one row: by email, or by full name", () => {
  const e = build({ invites: [invite()], bookings: [booking({ guestName: "Someone", guestEmail: " ONE@example.com" })] });
  assert.equal(e.length, 1);
  assert.equal(e[0].at, at(6 * D));
  assert.equal(build({ invites: [invite()], bookings: [booking({ guestName: "guest  one", guestEmail: "new@example.com" })] }).length, 1);
  // A first name on its own is not enough to say it's the same person.
  assert.equal(build({ invites: [invite({ guestName: "Guest" })], bookings: [booking({ guestName: "Guest", guestEmail: "new@example.com" })] }).length, 2);
});

test("a second recording with the same guest is a second row", () => {
  assert.equal(build({ invites: [invite({ whenIso: at(2 * D) })], bookings: [booking()] }).length, 2);
  assert.equal(build({ invites: [invite({ whenIso: at(6 * D + H / 2) })], bookings: [booking()] }).length, 1);
});

test("inviting someone back doesn't land on their last visit", () => {
  const r = build({ invites: [invite({ invitedAt: at(-D) })], bookings: [booking({ start: at(-20 * D) })] });
  assert.deepEqual(r.map((x) => [x.key, x.tab]), [["invite-1", "waiting"], ["booking-50", "completed"]]);
  // Sent before that visit: the visit is what it was for.
  assert.equal(build({ invites: [invite({ invitedAt: at(-30 * D) })], bookings: [booking({ start: at(-20 * D) })] }).length, 1);
});

test("one booking joins one invitation, and one invitation takes one booking", () => {
  const r = build({ invites: [invite(), invite({ id: 2 })], bookings: [booking()] });
  assert.deepEqual(r.map((x) => [x.key, !!x.at]), [["invite-2", true], ["invite-1", false]]);
  const two = build({ invites: [invite()], bookings: [booking(), booking({ id: 51, start: at(3 * D) })] });
  assert.deepEqual(two.map((x) => x.key), ["invite-1", "booking-50"]);
});

test("tabs: waiting, answered, completed", () => {
  const r = build({ invites: [
    invite({ id: 1, whenIso: at(D) }),
    invite({ id: 2, whenIso: at(2 * D), status: "answered", answeredAt: at(-H) }),
    invite({ id: 3, whenIso: at(-D), status: "answered", answeredAt: at(-2 * D), answersSeenAt: at(-2 * D) }),
    invite({ id: 4, whenIso: at(-2 * D) }),
    invite({ id: 5, usedRec: 9, status: "answered", answeredAt: at(-9 * D) }),
  ] });
  assert.deepEqual(r.map((x) => [x.invite!.id, x.tab]), [[1, "waiting"], [2, "answered"], [3, "completed"], [4, "completed"], [5, "completed"]]);
  assert.deepEqual(r.map(isNewAnswer), [false, true, false, false, true]);
});

test("a guest with a day ahead is coming up, even when another recording took their photo", () => {
  assert.equal(build({ invites: [invite({ whenIso: at(D), status: "answered", usedRec: 4 })] })[0].tab, "answered");
});

test("it stays under Coming up while they're on, then moves to Past", () => {
  const one = (start: number) => build({ bookings: [booking({ start: at(start) })] })[0].past;
  assert.equal(one(-20 * 60_000), false);
  assert.equal(one(-31 * 60_000), true);
  assert.equal(build({ invites: [invite({ whenIso: at(-50 * 60_000) })] })[0].past, false);
});

test("soonest first, no time yet after, then Past newest first", () => {
  const r = build({
    invites: [invite({ id: 1, guestEmail: "a@x.io", guestName: "A B", invitedAt: at(-D) }), invite({ id: 2, guestEmail: "b@x.io", guestName: "B C", notSent: true, invitedAt: at(-5 * D) }), invite({ id: 3, guestEmail: "c@x.io", guestName: "C D", whenIso: at(9 * D) }),
      invite({ id: 4, guestEmail: "d@x.io", guestName: "D E", whenIso: at(-9 * D) }), invite({ id: 5, guestEmail: "e@x.io", guestName: "E F", whenIso: at(-2 * D) })],
    bookings: [booking()],
  });
  assert.deepEqual(r.map((x) => x.key), ["booking-50", "invite-3", "invite-2", "invite-1", "invite-5", "invite-4"]);
});

test("a deleted invitation: the guest still shows while they're coming, not after", () => {
  assert.equal(build({ bookings: [booking({ inviteId: 99 })] }).length, 1);
  assert.equal(build({ bookings: [booking({ inviteId: 99, start: at(-D) })] }).length, 0);
});

test("Delete never cancels a past booking, so no guest is emailed about a day that's gone", () => {
  const past = build({ bookings: [booking({ start: at(-D) })] })[0];
  assert.deepEqual(past.bookingIds, []);
  assert.equal(past.sched, null);
  assert.equal(deleteGuestLines(past), null);
  const both = build({ invites: [invite({ whenIso: at(-D), status: "answered" })], bookings: [booking({ inviteId: 1, start: at(-D) })] })[0];
  assert.deepEqual(both.bookingIds, []);
  assert.ok(!deleteGuestLines(both)!.join(" ").includes("email"));
  assert.ok(deleteGuestLines(build({ bookings: [booking()] })[0])!.join(" ").includes("gets an email that it's cancelled"));
});

test("actions come from their row on Episodes, for this guest alone", () => {
  const sched = { key: "setup:s1", showId: 3, title: "T", guest: "Guest One", at: at(6 * D), tz: "America/Chicago", state: "scheduled" as const, setupId: "s1", inviteId: 1, where: "studio" as const, inviteIds: [1, 2], bookingIds: [], moveUrl: "", zoomLink: "" };
  const r = build({ invites: [invite({ whenIso: at(6 * D) })], scheduled: [sched] })[0];
  assert.equal(r.sched?.setupId, "s1");
  assert.equal(r.sched?.key, "setup:s1");
  assert.deepEqual(r.sched?.inviteIds, [1]);
});

test("a Zoom invitation opens its Zoom link; one with no link has none to open", () => {
  const z = build({ invites: [invite({ whenIso: at(D), zoomLink: "https://zoom.us/j/1" })] })[0];
  assert.deepEqual([z.sched?.where, z.sched?.zoomLink], ["zoom", "https://zoom.us/j/1"]);
});

test("a booked guest's brief is found by their email", () => {
  const r = build({ bookings: [booking()], briefs: [{ id: 8, guestEmail: "One@example.com" }, { id: 3, guestEmail: "one@example.com" }] });
  assert.equal(r[0].briefId, 8);
});

test("an address opens its row, by the invitation or by a booking that joined it", async () => {
  const { findGuest } = await import("../shared/guestCalendar.js");
  const rows = [{ key: "invite-7", bookingIds: [50] }, { key: "booking-51", bookingIds: [51] }] as any;
  assert.equal(findGuest(rows, "invite-7")?.key, "invite-7");
  assert.equal(findGuest(rows, "booking-50")?.key, "invite-7");
  assert.equal(findGuest(rows, "booking-51")?.key, "booking-51");
  assert.equal(findGuest(rows, "booking-9"), undefined);
});

test("the photo a host picked: by the invitation or the booking, never the day", () => {
  const pick = (who: string, o: object = {}) => ({ who, at: at(-D), hidden: false, ...o });
  // Moved to another day, it's the same booking.
  for (const start of [at(6 * D), at(9 * D)]) assert.equal(build({ bookings: [booking({ start })], picks: [pick("b:50"), pick("b:51")] })[0].pick?.who, "b:50");
  // Invited after they booked: the photo comes along, and a newer one on the invitation wins.
  const both = { invites: [invite({ whenIso: at(6 * D) })], bookings: [booking({ inviteId: 1 })] };
  assert.deepEqual(build(both)[0].who, ["i:1", "b:50"]);
  assert.equal(build({ ...both, picks: [pick("b:50")] })[0].pick?.who, "b:50");
  assert.equal(build({ ...both, picks: [pick("b:50"), pick("i:1")] })[0].pick?.who, "i:1");
  assert.equal(build(both)[0].pick, null);
});

test("the host's photo stays when the guest sends one; a photo taken off comes back only for a new one", () => {
  const sent = (answeredAt: string) => ({ invites: [invite({ status: "answered", hasPhoto: true, answeredAt })] });
  assert.equal(build({ ...sent(at(-H)), picks: [{ who: "i:1", at: at(-D), hidden: false }] })[0].pick?.hidden, false);
  assert.equal(build({ ...sent(at(-2 * D)), picks: [{ who: "i:1", at: at(-D), hidden: true }] })[0].pick?.hidden, true);
  assert.equal(build({ ...sent(at(-H)), picks: [{ who: "i:1", at: at(-D), hidden: true }] })[0].pick, null);
});
