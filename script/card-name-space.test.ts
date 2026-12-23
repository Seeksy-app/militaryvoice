// A long guest name on a show's own card keeps clear of the logo in the corner (23 Dec 2026: a 13-letter name ended about
// 10 px from it). A name that already fits is drawn exactly as before. Run: npx tsx script/card-name-space.test.ts
import assert from "node:assert/strict";
import sharp from "sharp";
import { GUEST_CARD, NAME_LOGO_GAP, logoEdge, placeName, renderStyledCard } from "../server/guestCard.ts";

// A made-up logo the shape of the real one: a narrow mark on top, wide words under it, clear around them.
const logo = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="146" height="176"><rect x="45" y="0" width="56" height="75" fill="#fff"/><rect x="0" y="100" width="146" height="60" fill="#fff"/></svg>`)).png().toBuffer();
const at = { left: GUEST_CARD.w - 146 - 40, top: GUEST_CARD.h - 176 - 26 };
const edge = await logoEdge(logo, at, 499, 553);
assert.equal(edge, at.left + 45, "the narrow mark beside the name, not the wide words below");
assert.equal(await logoEdge(logo, at, 0, 200), GUEST_CARD.w, "nothing of it on those rows");

const short = placeName("Sam Sample", 950, edge);
assert.deepEqual([short.size, short.x], [40, 950], "a short name stays as it was");
const long = placeName("Jordan Samplewood", 950, edge);
assert.ok(long.size < 40 && long.size >= 22 && long.x === 950, "a long one shrinks, still under its photo");
for (const n of ["Sam Sample", "Jordan Samplewood", "Lt. Col. Alexandria Montgomery-Samplewood", "Command Sergeant Major Maximilian Montgomery-Samplewood III"]) {
  const p = placeName(n, 950, edge, 600);
  assert.ok(p.right <= edge - NAME_LOGO_GAP + 0.01, `${n} keeps clear of the logo`);
  assert.ok(p.right - 2 * (p.right - p.x) >= 599.9, `${n} keeps clear of the host's name`);
}
assert.equal(placeName("Jordan Samplewood", 950, GUEST_CARD.w).size, 40, "no logo beside it: only the old limit");

// The drawn picture itself: the strip just left of the logo's mark has no ink in it.
const photo = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#567" } }).png().toBuffer();
const background = await sharp({ create: { width: 1280, height: 720, channels: 3, background: "#000" } }).png().toBuffer();
for (const guestName of ["Jordan Samplewood", "Lt. Col. Alexandria Montgomery-Samplewood"]) {
  const png = await renderStyledCard({ background, logo, hostName: "Host Name", hostPhoto: photo, guestName, guestPhoto: photo });
  const strip = await sharp(png).extract({ left: edge - NAME_LOGO_GAP + 1, top: 505, width: NAME_LOGO_GAP - 2, height: 48 }).greyscale().raw().toBuffer();
  assert.ok(Math.max(...strip) < 20, `${guestName}: clear space in the picture`);
}
console.log("card-name-space: ok");
