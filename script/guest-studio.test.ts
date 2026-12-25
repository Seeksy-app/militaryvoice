// "Build studio" on the Guest calendar (24 Dec 2026): the rules. Which studio is the usual one, what of its guest is left out, and
// whose studio a scheduled row is. The route itself is in guest-studio-db.test.ts.
// Run: npx tsx --test script/guest-studio.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { naming, usualStudio, withoutGuest } from "../server/guestStudio.js";
import { freshLook } from "../server/roomKit.js";
import { buildScheduled, type BuildIn } from "../server/scheduledRecordings.js";

const asset = (id: string, name: string, kind = "video") => ({ id, kind, name, mime: "", sec: 1, url: "" }) as any;
const clip = (id: string, name: string, role = "") => ({ asset: asset(id, name), role, loop: false }) as any;
const look = (o: any = {}) => { const { rev: _r, ...l } = freshLook(); return { ...l, ...o } as any; };
let n = 0;
const scene = (o: any) => ({ id: `s${++n}`, n: 1, layout: "side", stage: [], type: "two", people: 2, ...o });

test("a guest's name is found in words and in file names, and a first name alone isn't enough", () => {
  const n = naming(["Pat Example", "Cher"]);
  for (const t of ["Pat Example, author", "pat-example-promo.mp4", "PatExample_final.mov", "Example, Pat"]) assert.ok(n(t), t);
  for (const t of ["Pat on the back", "For example", "", undefined, "Cherish the day"]) assert.ok(!n(t), String(t));
});

test("the usual studio: recorded last, whatever was opened since; else the one used last; a kept copy never", () => {
  const s = (id: string, o: any = {}) => ({ id, usedAt: "2026-12-01", ...o });
  const a = s("a", { sessions: [{ kind: "recorded", at: "2026-12-10" }] }), b = s("b", { sessions: [{ kind: "recorded", at: "2026-12-02" }], usedAt: "2026-12-20" });
  assert.equal((usualStudio([b, a, s("c", { usedAt: "2026-12-21" })]) as any).id, "a");
  assert.equal((usualStudio([s("d", { usedAt: "2026-12-09", guest: { who: [], name: "", follow: true } }), s("e", { usedAt: "2026-12-03" })]) as any).id, "e", "their own before one we made");
  assert.equal(usualStudio([s("x", { auto: true })]), null); assert.equal(usualStudio([]), null);
});

test("the last guest is left out; what the host always uses stays", () => {
  const src = look({
    videos: [clip("in", "Show open", "intro"), clip("ad", "Sponsor"), clip("g", "Book trailer"), clip("n", "pat-example-reel.mp4")],
    banners: [{ id: "1", text: "Follow the show", seconds: 0 }, { id: "2", text: "Pat Example, author", seconds: 0 }, { id: "3", text: "Their new book", seconds: 0 }],
    scenes: [
      scene({ name: "Just us", stage: ["guest-77"], boxes: [{ id: "b", kind: "camera", who: "guest-77" }, { id: "h", kind: "camera", who: "host" }] }), scene({ name: "Pat Example", type: "media", media: asset("card", "Card", "photo") }),
      scene({ name: "Break", type: "media", media: asset("slide", "Slide", "photo") }), scene({ name: "About", type: "profile", profile: { who: "guest-77", photo: null, name: "Pat Example", title: "Author", line: "x", links: ["https://x.co"] } }),
      scene({ name: "Me", type: "profile", profile: { who: "h", photo: null, name: "Sam Host", title: "Host", line: "", links: [] } }),
    ],
  });
  const other = look({ videos: [clip("ad", "Sponsor")], banners: [{ id: "9", text: "Follow the show", seconds: 0 }], scenes: [scene({ name: "Break", type: "media", media: asset("slide", "Slide", "photo") })] });
  const out = withoutGuest(src, [other], ["Pat Example", "Sam Host"], "Sam Host");
  assert.deepEqual(out.videos.map((v) => v.asset.id), ["in", "ad"]); assert.deepEqual(out.banners.map((b) => b.text), ["Follow the show"]);
  assert.deepEqual(out.scenes.map((s) => s.name), ["Just us", "Guest", "Break", "About", "Me"]);
  assert.deepEqual(out.scenes[0].stage, []); assert.deepEqual(out.scenes[0].boxes!.map((b) => b.who), ["next", "host"]);
  assert.equal(out.scenes[1].media, null); assert.equal(out.scenes[2].media!.id, "slide");
  assert.equal(out.scenes[3].profile!.name, ""); assert.deepEqual(out.scenes[3].profile!.links, []); assert.equal(out.scenes[4].profile!.name, "Sam Host");
  assert.ok(!/pat.?example/i.test(JSON.stringify(out)), "the name is nowhere");
  // Their only studio: nothing to compare with, so only what names a guest goes.
  assert.deepEqual(withoutGuest(src, [], ["Pat Example"], "").videos.map((v) => v.asset.id), ["in", "ad", "g"]);
  assert.equal(src.videos.length, 4, "the old studio isn't changed");
});

test("two guests an hour apart: each is in their own studio", () => {
  const at = "2026-12-29T15:00:00.000Z", next = "2026-12-29T16:00:00.000Z";
  const base: BuildIn = { now: Date.parse("2026-12-25T00:00:00Z"), shows: [{ id: 1, slug: "s", title: "S" }], nameShow: null, studioShowId: 1, setups: [], invites: [], bookings: [], bookingTz: "", recordings: [] };
  const v = { id: 12, guestName: "B Guest", whenIso: next, showId: 1, studioSetup: "", zoomLink: "https://x/my-studio/join/t" };
  const A = { id: "aa", name: "A Guest", showId: 1, scheduledAt: at, tz: null, guest: { who: ["b:5"], name: "A Guest" } }, book = { id: 5, guestName: "A Guest", start: at, inviteId: 0 };
  const one = buildScheduled({ ...base, setups: [A], invites: [v], bookings: [book] });
  assert.deepEqual(one.map((r) => [r.guest, r.setupId, r.inviteIds, r.bookingIds]), [["A Guest", "aa", [], [5]], ["B Guest", null, [12], []]]);
  const two = buildScheduled({ ...base, setups: [A, { id: "bb", name: "B Guest", showId: 1, scheduledAt: next, tz: null, guest: { who: ["i:12"], name: "B Guest" } }], invites: [{ ...v, studioSetup: "bb" }], bookings: [book] });
  assert.deepEqual(two.map((r) => [r.guest, r.setupId]), [["A Guest", "aa"], ["B Guest", "bb"]]);
  // A studio of the host's own, scheduled near the invitation, takes it as before.
  assert.equal(buildScheduled({ ...base, setups: [{ id: "cc", name: "Tuesday", showId: 1, scheduledAt: at, tz: null }], invites: [v] })[0].inviteIds[0], 12);
});
