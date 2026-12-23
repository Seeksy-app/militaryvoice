// The intro preview names the guest saved on the recording (23 Dec 2026: two guests were saved in the Guest card, and the
// preview still asked who the guest was). Run: npx tsx script/voiced-guest.test.ts
import assert from "node:assert/strict";
import { voicedGuest } from "../server/voicedGuest.ts";

const card = (name: unknown) => JSON.stringify({ name, photoKey: "guest-cards/x.jpg" });
assert.equal(voicedGuest(undefined, card("Saved Guest"), undefined, undefined), "Saved Guest", "the saved guest, before any edit");
assert.equal(voicedGuest("Typed Guest", card("Saved Guest"), "Last Guest", "Sent Guest"), "Typed Guest", "typed now wins");
assert.equal(voicedGuest(undefined, card(" Saved Guest "), "Savd Guest", undefined), "Saved Guest", "a corrected card beats the last edit");
assert.equal(voicedGuest(undefined, card("Saved Guest"), "", undefined), "Saved Guest", "and a solo edit made before the guest was known");
assert.equal(voicedGuest("", card("Saved Guest"), undefined, undefined), "", "asked for solo stays solo");
assert.equal(voicedGuest(undefined, null, "Last Guest", "Sent Guest"), "Last Guest");
assert.equal(voicedGuest(undefined, null, "", "Sent Guest"), "", "a solo edit stays solo with no card");
assert.equal(voicedGuest(undefined, "", undefined, "Sent Guest"), "Sent Guest");
for (const none of [null, undefined, "", "{}", "null", "not json", card("  "), card(5)]) assert.equal(voicedGuest(undefined, none, undefined, undefined), undefined, `nobody yet: ${none}`);
console.log("voiced-guest: ok");
